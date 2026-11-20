import { createHash } from 'node:crypto';
import type { Blueprint, BlueprintCitation, BlueprintResult, Evidence, Job, Resource, VideoAnalysis, VideoAnalysisResult, VideoFormat } from '../shared/types.ts';
import { resourceFormat } from '../shared/types.ts';
import { callSkill, mergeUsage, requireProvider, type Usage } from './ai/llm.ts';
import { HttpError, must, newId, now, q, touchProject } from './db.ts';
import { isRunning, plainError, startJob, type JobContext } from './jobs.ts';
import { getResource } from './library.ts';
import { coverage, evidenceOf, startRecognition } from './recognition.ts';

/**
 * Per-video analysis (lives in Review, runs on request) and the Insights blueprint
 * (combines analysed references into one structure + techniques for Plan).
 */

const round1 = (n: number) => Math.round(n * 10) / 10;
const isOutput = (r: Resource) => r.origin === 'draft' || r.origin === 'generated';

// ---------- Per-video analysis ----------

/** Changes when recognised evidence is corrected or re-run, so a stale analysis can be flagged. */
export function evidenceFingerprint(resourceId: string): string {
  // Content, not ids: ids are remapped on import and duplication, the evidence itself is not.
  const rows = q.raw('SELECT track, start_s, text FROM evidence WHERE resource_id = ? ORDER BY start_s, track, text', resourceId) as { track: string; start_s: number; text: string }[];
  return createHash('sha1').update(rows.map((r) => `${r.track}|${r.start_s}|${r.text}`).join('\n')).digest('hex').slice(0, 16);
}

export interface AnalysisState {
  current: VideoAnalysis | null;
  evidenceChanged: boolean;
  last: VideoAnalysis | null;
}

export function analysisState(resourceId: string): AnalysisState {
  const current = q.get<VideoAnalysis>(`SELECT * FROM video_analyses WHERE resource_id = ? AND status = 'complete' ORDER BY created_at DESC, version DESC LIMIT 1`, resourceId) ?? null;
  const last = q.get<VideoAnalysis>('SELECT * FROM video_analyses WHERE resource_id = ? ORDER BY created_at DESC, version DESC LIMIT 1', resourceId) ?? null;
  return { current, last, evidenceChanged: Boolean(current && current.evidenceFingerprint !== evidenceFingerprint(resourceId)) };
}

function evidenceInput(r: Resource, evidence: Evidence[], cap = 320) {
  const step = Math.max(1, Math.ceil(evidence.length / cap));
  return evidence.filter((_, i) => i % step === 0).map((e) => ({ t: round1(e.startS), end: e.endS == null ? null : round1(e.endS), track: e.track, text: e.text.slice(0, 300) }));
}

/** Runs inside a job. Writes and returns a new analysis row; a failure is stored as failed and never replaces the current one. */
async function analyseVideo(r: Resource, ctx: JobContext, onUsage: (u: Partial<Usage>) => void): Promise<VideoAnalysis> {
  const evidence = evidenceOf(r.id);
  if (!evidence.length) throw new Error(`“${r.name}” has no recognition results yet.`);
  const prev = q.get<{ v: number }>('SELECT MAX(version) v FROM video_analyses WHERE resource_id = ?', r.id)?.v ?? 0;
  const row: VideoAnalysis = { id: newId('van'), projectId: r.projectId, resourceId: r.id, version: prev + 1, status: 'processing', error: null, result: null, evidenceFingerprint: evidenceFingerprint(r.id), createdAt: now() };
  q.insert('video_analyses', row);
  try {
    const cov = coverage(r);
    const duration = r.duration ?? Math.max(...evidence.map((e) => e.endS ?? e.startS), 1);
    const format: VideoFormat = resourceFormat(r) ?? (duration <= 90 ? 'short' : 'long');
    const out = await callSkill(
      'video-analysis',
      { name: r.name, durationS: round1(duration), format, coverage: { speech: cov.speech.state, frames: cov.visual.state, note: cov.speech.note ?? '' }, evidence: evidenceInput(r, evidence) },
      { signal: ctx.signal, onUsage },
    );
    ctx.check();
    const clamp = (t: number) => round1(Math.max(0, Math.min(duration, t)));
    const near = (t: number) => evidence.some((e) => e.startS <= t + 2 && (e.endS ?? e.startS) >= t - 2);
    const result: VideoAnalysisResult = {
      format,
      structure: out.structure
        .filter((b) => b.label)
        .map((b) => ({ label: b.label.slice(0, 40), role: b.role.slice(0, 200), startS: clamp(b.startS), endS: clamp(Math.max(b.endS, b.startS)) }))
        .sort((a, b) => a.startS - b.startS)
        .slice(0, 7),
      techniques: out.techniques
        .filter((t) => t.name)
        .slice(0, 3)
        .map((t) => ({ name: t.name.slice(0, 60), whatItDoes: t.whatItDoes.slice(0, 240), startS: clamp(t.startS), quote: t.quote.slice(0, 240), supported: near(clamp(t.startS)) })),
      hook: out.hook.slice(0, 200) || 'none',
      cta: out.cta.slice(0, 200) || 'none',
      limits: out.limits.slice(0, 3),
    };
    if (!result.structure.length) throw new Error('The analysis came back without a structure. Nothing was saved; you can retry.');
    q.update('video_analyses', row.id, { status: 'complete', result });
    return { ...row, status: 'complete', result };
  } catch (err) {
    q.update('video_analyses', row.id, { status: ctx.signal.aborted ? 'stopped' : 'failed', error: ctx.signal.aborted ? null : plainError(err) });
    throw err;
  }
}

function usageTracker(ctx: JobContext) {
  let usage: Partial<Usage> = {};
  return (u: Partial<Usage>) => {
    usage = mergeUsage(usage, u);
    ctx.setMeta({ usage });
  };
}

/** Analyse one video on request. With `recognizeFirst`, unrecognised sources are recognised, then analysed. */
export function startVideoAnalysis(resourceId: string, opts: { recognizeFirst?: boolean } = {}): Job {
  const r = getResource(resourceId);
  if (r.trashedAt) throw new HttpError(409, 'This file is in Trash.', 'Restore it first.');
  if (isOutput(r)) throw new HttpError(409, 'Generated clips and drafts are outputs, not references, so they are not analysed.');
  if (r.kind !== 'video' && r.kind !== 'audio') throw new HttpError(409, 'Only video and audio references can be analysed.');
  requireProvider();
  if (isRunning('video-analysis', r.id)) throw new HttpError(409, 'This video is already being analysed.');
  if (!evidenceOf(r.id).length) {
    if (!opts.recognizeFirst) throw new HttpError(409, 'Recognise this video first.', 'Use “Recognise and analyse”.');
    // Recognition first; the analysis starts when it finishes with usable results.
    return startRecognition(r.id, { then: (status) => (status === 'completed' || status === 'partial') && evidenceOf(r.id).length && startVideoAnalysis(r.id) });
  }
  return startJob({ projectId: r.projectId, type: 'video-analysis', targetId: r.id, label: `Analysing “${r.name}”` }, async (ctx) => {
    ctx.progress(0.1, 'Reading the evidence');
    await analyseVideo(r, ctx, usageTracker(ctx));
    touchProject(r.projectId);
  });
}

// ---------- Blueprint ----------

export interface ReferenceCheck {
  ok: Resource[];
  needsRecognition: Resource[];
  needsAnalysis: Resource[];
  formats: { short: string[]; long: string[] };
}

export function checkReferences(projectId: string, resourceIds: string[]): ReferenceCheck {
  const refs = [...new Set(resourceIds)].map((id) => getResource(id)).filter((r) => r.projectId === projectId && !r.trashedAt && !isOutput(r) && (r.kind === 'video' || r.kind === 'audio'));
  const formats = { short: [] as string[], long: [] as string[] };
  for (const r of refs) {
    const a = analysisState(r.id).current?.result?.format;
    const f = a ?? resourceFormat(r) ?? 'long';
    formats[f].push(r.id);
  }
  return {
    ok: refs,
    needsRecognition: refs.filter((r) => !evidenceOf(r.id).length),
    needsAnalysis: refs.filter((r) => evidenceOf(r.id).length && !analysisState(r.id).current),
    formats,
  };
}

export type BlueprintStart = { job: Job; blueprint: Blueprint; analysing: number } | { needsSplit: { short: string[]; long: string[] } };

export function startBlueprint(projectId: string, resourceIds: string[], instruction: string): BlueprintStart {
  requireProvider();
  const check = checkReferences(projectId, resourceIds);
  if (!check.ok.length) throw new HttpError(400, 'Choose at least one reference video.', 'Tick the references to combine.');
  if (check.needsRecognition.length)
    throw new HttpError(409, `${check.needsRecognition.map((r) => `“${r.name}”`).join(', ')} ${check.needsRecognition.length === 1 ? 'has' : 'have'} not been recognised yet.`, 'Open it in Review and choose “Recognise and analyse”, or leave it out.');
  // Short- and long-form structures are never averaged into one blueprint.
  if (check.formats.short.length && check.formats.long.length) return { needsSplit: check.formats };

  const refs = check.ok;
  const blueprint: Blueprint = { id: newId('bpt'), projectId, resourceIds: refs.map((r) => r.id), instruction, status: 'processing', error: null, result: null, createdAt: now() };
  q.insert('blueprints', blueprint);
  const toAnalyse = check.needsAnalysis;

  const job = startJob(
    { projectId, type: 'blueprint', targetId: blueprint.id, label: refs.length === 1 ? 'Building the blueprint' : `Combining ${refs.length} references` },
    async (ctx) => {
      const onUsage = usageTracker(ctx);
      for (const [n, r] of toAnalyse.entries()) {
        ctx.progress((n / (toAnalyse.length + 1)) * 0.8, `Analysing ${n + 1} of ${toAnalyse.length}: ${r.name}`);
        await analyseVideo(r, ctx, onUsage);
      }
      ctx.check();
      ctx.progress(0.85, refs.length === 1 ? 'Turning it into a blueprint' : 'Combining the references');
      const keys = refs.map((_, i) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : ''));
      const analyses = refs.map((r) => analysisState(r.id).current!.result!);
      const format: VideoFormat = analyses[0]?.format ?? 'long';
      const creators = refs.map((r) => (r.source.creator ?? '').trim().toLowerCase());
      const sameCreator = creators.every((c) => c && c === creators[0]);
      const input = {
        references: refs.map((r, i) => {
          const ev = evidenceOf(r.id);
          const a = analyses[i];
          const excerpts = a.techniques
            .flatMap((t) => ev.filter((e) => Math.abs(e.startS - t.startS) <= 2).slice(0, 2))
            .slice(0, 4)
            .map((e) => ({ t: round1(e.startS), track: e.track, text: e.text.slice(0, 200) }));
          return { key: keys[i], name: r.name, creator: r.source.creator ?? '', platform: r.source.platform ?? '', format: a.format, durationS: r.duration, analysis: a, excerpts };
        }),
        hint: { count: refs.length, sameCreator, format },
        context: Object.fromEntries(Object.entries(q.get<{ brief: { fields: Record<string, { value: string }> } }>('SELECT brief_json FROM projects WHERE id = ?', projectId)?.brief.fields ?? {}).map(([k, v]) => [k, v.value])),
        instruction,
      };
      const out = await callSkill('blueprint-synthesis', input, { signal: ctx.signal, onUsage });
      ctx.check();

      const byKey = new Map(refs.map((r, i) => [keys[i], { r, a: analyses[i] }]));
      const cite = (list: { ref: string; startS: number; quote: string }[]): BlueprintCitation[] =>
        list
          .map((c) => ({ ...c, ref: c.ref.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') }))
          .filter((c) => byKey.has(c.ref))
          .slice(0, 6)
          .map((c) => {
            const { r } = byKey.get(c.ref)!;
            const t = round1(Math.max(0, Math.min(r.duration ?? c.startS, c.startS)));
            const supported = evidenceOf(r.id).some((e) => e.startS <= t + 2 && (e.endS ?? e.startS) >= t - 2);
            return { ref: c.ref, resourceId: r.id, startS: t, quote: c.quote.slice(0, 200), supported };
          });
      // The set type is checked against what the code knows, not taken on trust.
      let setType = out.setType;
      if (refs.length === 1) setType = 'single';
      else if (setType === 'single') setType = sameCreator ? 'series' : 'mixed';
      else if (setType === 'series' && !sameCreator && creators.every(Boolean)) setType = 'mixed';
      const beats = out.structure.filter((b) => b.label).slice(0, 7);
      const total = beats.reduce((n, b) => n + (b.share ?? 0), 0);
      const result: BlueprintResult = {
        setType,
        format,
        summary: out.summary.slice(0, 240),
        refs: refs.map((r, i) => ({ key: keys[i], resourceId: r.id, name: r.name, creator: r.source.creator ?? '' })),
        structure: beats.map((b) => ({
          label: b.label.slice(0, 40),
          purpose: b.purpose.slice(0, 200),
          share: b.share != null && total > 0 ? Math.round((b.share / total) * 100) : null,
          seconds: b.seconds != null && b.seconds > 0 ? round1(b.seconds) : null,
          guidance: b.guidance.slice(0, 240),
          citations: cite(b.citations),
        })),
        techniques: out.techniques.filter((t) => t.name).slice(0, 5).map((t) => ({ name: t.name.slice(0, 60), howToUse: t.howToUse.slice(0, 240), why: t.why.slice(0, 200), citations: cite(t.citations) })),
        avoid: out.avoid.filter(Boolean).slice(0, 3).map((a) => a.slice(0, 160)),
        options: setType === 'mixed' ? out.options.filter(Boolean).slice(0, 3).map((o) => o.slice(0, 200)) : [],
        limits: out.limits.slice(0, 200),
      };
      if (!result.structure.length || !result.techniques.length) throw new Error('The blueprint came back incomplete. Nothing was saved; you can retry.');
      q.update('blueprints', blueprint.id, { status: 'complete', result });
      touchProject(projectId);
    },
    // A failed or stopped run never replaces the previous blueprint: it is a separate row.
    { onSettled: (status, error) => status !== 'completed' && q.update('blueprints', blueprint.id, { status: status === 'stopped' ? 'stopped' : 'failed', error }) },
  );
  return { job, blueprint, analysing: toAnalyse.length };
}

export const currentBlueprint = (projectId: string) =>
  q.get<Blueprint>(`SELECT * FROM blueprints WHERE project_id = ? AND status = 'complete' ORDER BY created_at DESC LIMIT 1`, projectId) ?? null;

export const blueprintOf = (id: string | null | undefined) => (id ? (q.get<Blueprint>(`SELECT * FROM blueprints WHERE id = ? AND status = 'complete'`, id) ?? null) : null);

/** What Plan's skills receive: the blueprint without citations or bookkeeping. */
export function blueprintForPlan(b: Blueprint | null) {
  const r = b?.result;
  if (!r) return null;
  return {
    summary: r.summary,
    format: r.format,
    structure: r.structure.map(({ label, purpose, share, seconds, guidance }) => ({ label, purpose, share, seconds, guidance })),
    techniques: r.techniques.map(({ name, howToUse }) => ({ name, howToUse })),
    avoid: r.avoid,
  };
}

export const mustBlueprint = (id: string) => must(q.byId<Blueprint>('blueprints', id), 'Blueprint');
