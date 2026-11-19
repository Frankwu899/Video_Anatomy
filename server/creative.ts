import type {
  Analysis, AnalysisResult, Attachment, Brief, Direction, DirectionContent, Job, Message, Project, Proposal, Resource, Series, Shot, Storyboard, StoryboardVersion, Video,
} from '../shared/types.ts';
import { BRIEF_FIELDS } from '../shared/types.ts';
import { callSkill, mergeUsage, requireProvider, type Usage } from './ai/llm.ts';
import { ProposalOut } from './ai/schemas.ts';
import { HttpError, must, newId, now, q, touchProject } from './db.ts';
import { plainError, startJob, stopJobsFor, type JobContext } from './jobs.ts';
import { getResource, resourceCols } from './library.ts';
import { coverage, evidenceOf } from './recognition.ts';

/** Reasoning steps: intake, analysis, topics, directions, storyboard. Each is one skill call. */

export const QUESTION_BUDGET = 2;

const track = (ctx: JobContext) => {
  let usage: Partial<Usage> = {};
  return (u: Partial<Usage>) => {
    usage = mergeUsage(usage, u);
    ctx.setMeta({ usage });
  };
};

export const projectOf = (id: string) => must(q.byId<Project>('projects', id), 'Project');

export function contextOf(project: Project): Record<string, string> {
  return Object.fromEntries(Object.entries(project.brief.fields).map(([k, v]) => [k, v.value]));
}

// ---------- Intake (bounded grill-me) ----------

export function questionsAsked(projectId: string) {
  return q.all<Message>(`SELECT * FROM messages WHERE project_id = ? AND role = 'assistant' AND status = 'complete'`, projectId).filter((m) => m.meta.question).length;
}

export function runIntakeTurn(assistantId: string, opts: { deeper?: boolean } = {}): Job {
  requireProvider();
  const assistant = must(q.byId<Message>('messages', assistantId), 'Message');
  const user = must(q.byId<Message>('messages', assistant.replyTo ?? ''), 'Message');
  const project = projectOf(assistant.projectId);
  q.update('messages', assistantId, { status: 'pending', content: '', meta: {} });

  return startJob({ projectId: project.id, type: 'intake', targetId: assistantId, label: 'Reading your assignment' }, async (ctx) => {
    const asked = questionsAsked(project.id);
    const remaining = Math.max(0, QUESTION_BUDGET - asked);
    const attachments = user.attachments.map((a: Attachment) => {
      const row = q.get<{ textContent: string | null }>('SELECT text_content FROM resources WHERE id = ?', a.resourceId);
      return { name: a.name, readable: a.textStatus === 'read', text: (row?.textContent ?? '').slice(0, 14_000) };
    });
    const history = q
      .all<Message>(`SELECT * FROM messages WHERE project_id = ? AND status = 'complete' AND created_at < ? ORDER BY created_at DESC LIMIT 8`, project.id, user.createdAt)
      .reverse()
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
    let out;
    try {
      out = await callSkill(
        'grill-me-intake',
        {
          userMessage: user.content,
          attachments,
          history,
          adopted: contextOf(project),
          pending: q.all<Proposal>('SELECT * FROM proposals WHERE project_id = ?', project.id).map((p) => ({ field: p.field, value: p.value })),
          fields: BRIEF_FIELDS.map(({ key, label, hint, group }) => ({ key, label, hint, group })),
          budget: { default: QUESTION_BUDGET, asked, remaining },
          deeper: Boolean(opts.deeper),
        },
        { signal: ctx.signal, onUsage: track(ctx) },
      );
    } catch (err) {
      // A stopped attempt leaves the message exactly as Stop set it.
      if (!ctx.signal.aborted) q.update('messages', assistantId, { status: 'failed', meta: { error: plainError(err) } });
      throw err;
    }
    // A stopped attempt must never modify the project (PRD M2).
    if (ctx.signal.aborted || q.byId<Message>('messages', assistantId)?.status !== 'pending') return 'stopped';

    // The budget is enforced here, not left to the model.
    const question = remaining > 0 || opts.deeper ? out.question : null;
    const draftReady = out.draftReady || !question;
    const known = new Set(BRIEF_FIELDS.map((f) => f.key));
    const adopted = contextOf(project);
    q.tx(() => {
      for (const raw of out.proposals) {
        const parsed = ProposalOut.safeParse(raw);
        // One unusable proposal is dropped; the reply and the other proposals survive.
        if (!parsed.success) continue;
        const p = parsed.data;
        if (!known.has(p.field) || !p.value || adopted[p.field] === p.value) continue;
        q.run('DELETE FROM proposals WHERE project_id = ? AND field = ?', project.id, p.field);
        q.insert('proposals', { id: newId('prp'), projectId: project.id, messageId: assistantId, field: p.field, value: p.value, kind: p.kind, source: p.source || (p.kind === 'stated' ? 'Your message' : 'Assistant suggestion'), rationale: p.rationale, createdAt: now() });
      }
      q.update('messages', assistantId, {
        status: 'complete',
        content: [out.reply, question].filter(Boolean).join('\n\n'),
        meta: { question, openItems: out.openItems.slice(0, 5), draftReady },
      });
    });
    touchProject(project.id);
  });
}

export function stopIntake(assistantId: string) {
  const message = must(q.byId<Message>('messages', assistantId), 'Message');
  if (message.status === 'pending') q.update('messages', assistantId, { status: 'stopped', meta: {} });
  stopJobsFor(assistantId);
}

export function setBriefField(project: Project, field: string, value: string, source: string) {
  if (!BRIEF_FIELDS.some((f) => f.key === field)) throw new HttpError(400, 'Unknown Brief field.');
  const brief: Brief & { changedAt?: string } = { ...project.brief, fields: { ...project.brief.fields } };
  const trimmed = value.trim();
  const before = brief.fields[field]?.value ?? '';
  if (trimmed) brief.fields[field] = { value: trimmed, source, adoptedAt: now() };
  else delete brief.fields[field];
  // Adopted inputs changed: downstream work created before this is flagged for review.
  if (before !== trimmed) brief.changedAt = now();
  q.update('projects', project.id, { brief, updatedAt: now() });
  return brief;
}

// ---------- Analysis ----------

export function startAnalysis(projectId: string, resourceIds: string[], instruction: string): { job: Job; analysis: Analysis } {
  requireProvider();
  const project = projectOf(projectId);
  const resources = resourceIds.map((id) => getResource(id)).filter((r) => r.projectId === projectId && !r.trashedAt);
  if (!resources.length) throw new HttpError(400, 'Select at least one reference to analyse.', 'In the Library, mark sources as “Selected for analysis”.');
  const withEvidence = resources.filter((r) => evidenceOf(r.id).length > 0);
  const skipped = resources.filter((r) => !withEvidence.includes(r));
  if (!withEvidence.length) throw new HttpError(409, 'None of the selected references has recognition results yet.', 'Open the reference in Review and run recognition first.');

  const analysis: Analysis = { id: newId('anl'), projectId, resourceIds: withEvidence.map((r) => r.id), instruction, status: 'processing', error: null, result: null, createdAt: now() };
  q.insert('analyses', analysis);

  const job = startJob(
    { projectId, type: 'analysis', targetId: analysis.id, label: `Analysing ${withEvidence.length} reference${withEvidence.length === 1 ? '' : 's'}` },
    async (ctx) => {
      ctx.progress(0.1, 'Reading the evidence');
      const references = withEvidence.map((r) => {
        const cov = coverage(r);
        const evidence = evidenceOf(r.id);
        // Keep very long sources within a sane request size by thinning evenly.
        const cap = 420;
        const step = Math.max(1, Math.ceil(evidence.length / cap));
        return {
          resourceId: r.id,
          name: r.name,
          durationS: r.duration,
          coverage: { speech: cov.speech.state, visual: cov.visual.state, note: [cov.speech.note, cov.speech.missing.length ? `${cov.speech.missing.length} audio section(s) not transcribed` : ''].filter(Boolean).join(' ') },
          evidence: evidence.filter((_, i) => i % step === 0).map((e) => ({ t: Math.round(e.startS * 10) / 10, end: e.endS == null ? null : Math.round(e.endS * 10) / 10, track: e.track, text: e.text.slice(0, 400) })),
        };
      });
      const out = await callSkill('reference-analysis', { references, context: contextOf(project), instruction }, { signal: ctx.signal, onUsage: track(ctx) });
      ctx.check();
      const byId = new Map(withEvidence.map((r) => [r.id, r]));
      const clamp = (r: Resource, t: number) => Math.max(0, Math.min(r.duration ?? t, t));
      const result: AnalysisResult = {
        headline: out.headline,
        references: out.references
          .filter((ref) => byId.has(ref.resourceId))
          .map((ref) => {
            const r = byId.get(ref.resourceId)!;
            return {
              ...ref,
              resourceName: r.name,
              beats: ref.beats
                .map((b, n) => ({ ...b, id: `B${n + 1}`, startS: clamp(r, b.startS), endS: clamp(r, Math.max(b.endS, b.startS)) }))
                .sort((a, b) => a.startS - b.startS),
            };
          }),
        insights: out.insights.slice(0, 6).map((ins, n) => ({
          ...ins,
          id: `I${n + 1}`,
          citations: ins.citations
            .filter((c) => byId.has(c.resourceId))
            .map((c) => {
              const r = byId.get(c.resourceId)!;
              const startS = clamp(r, c.startS);
              const endS = c.endS == null ? null : clamp(r, c.endS);
              const near = evidenceOf(r.id).some((e) => e.startS <= (endS ?? startS) + 2 && (e.endS ?? e.startS) >= startS - 2);
              return { resourceId: r.id, resourceName: r.name, startS, endS, quote: c.quote.slice(0, 300), supported: near };
            }),
        })),
        comparison: withEvidence.length > 1 ? out.comparison : null,
        limitations: [...out.limitations, ...skipped.map((r) => `“${r.name}” was left out because it has no recognition results yet.`)],
      };
      if (!result.references.length && !result.insights.length) throw new Error('The analysis came back empty. Nothing was saved; you can retry.');
      q.update('analyses', analysis.id, { status: 'complete', result });
      touchProject(projectId);
    },
    {
      // A failed or stopped run never replaces the previous useful analysis: it is a separate row.
      onSettled: (status, error) => {
        if (status !== 'completed') q.update('analyses', analysis.id, { status: status === 'stopped' ? 'stopped' : 'failed', error });
      },
    },
  );
  return { job, analysis };
}

export function currentAnalysis(projectId: string) {
  return q.get<Analysis>(`SELECT * FROM analyses WHERE project_id = ? AND status = 'complete' ORDER BY created_at DESC LIMIT 1`, projectId);
}

function insightsFor(projectId: string) {
  return (currentAnalysis(projectId)?.result?.insights ?? []).map((i) => ({ id: i.id, title: i.title, technique: i.technique, function: i.function, adaptation: i.adaptation }));
}

// ---------- Topics ----------

export function suggestTopics(projectId: string, opts: { instruction: string; count: number; seriesId?: string | null }): Job {
  requireProvider();
  const project = projectOf(projectId);
  const series = opts.seriesId ? q.byId<Series>('series', opts.seriesId) : undefined;
  return startJob({ projectId, type: 'topics', targetId: projectId, label: 'Suggesting topics' }, async (ctx) => {
    const out = await callSkill(
      'topic-ideation',
      {
        context: contextOf(project),
        insights: insightsFor(projectId),
        series: series ? { name: series.name, premise: series.premise } : null,
        existing: q.all<Video>('SELECT * FROM videos WHERE project_id = ? AND trashed_at IS NULL', projectId).map((v) => v.title),
        instruction: opts.instruction,
        count: Math.max(1, Math.min(6, opts.count || 3)),
      },
      { signal: ctx.signal, onUsage: track(ctx) },
    );
    ctx.check();
    // Preview only — nothing joins the plan until the user picks it (PRD M8).
    ctx.setMeta({ topics: out.topics.filter((t) => t.title), seriesId: opts.seriesId ?? null });
  });
}

// ---------- Directions ----------

export const directionsOf = (videoId: string) => q.all<Direction>('SELECT * FROM directions WHERE video_id = ? AND archived = 0 ORDER BY created_at', videoId);

export function addDirection(video: Video, content: DirectionContent, origin: Direction['origin'], lineageId?: string): Direction {
  const lineage = lineageId ?? newId('lin');
  const prev = q.all<Direction>('SELECT * FROM directions WHERE lineage_id = ? ORDER BY version DESC LIMIT 1', lineage)[0];
  const direction: Direction = { id: newId('dir'), videoId: video.id, lineageId: lineage, version: (prev?.version ?? 0) + 1, origin, content, approvedAt: null, archived: false, createdAt: now() };
  q.insert('directions', { ...direction, projectId: video.projectId });
  q.update('videos', video.id, { updatedAt: now() });
  return direction;
}

export function generateDirections(videoId: string, instruction: string, refineId?: string): Job {
  requireProvider();
  const video = must(q.byId<Video>('videos', videoId), 'Video');
  const project = projectOf(video.projectId);
  const current = refineId ? must(q.byId<Direction>('directions', refineId), 'Direction') : null;
  return startJob({ projectId: project.id, type: 'directions', targetId: videoId, label: current ? 'Refining direction' : 'Developing directions' }, async (ctx) => {
    const out = await callSkill(
      'creative-direction',
      { video: { title: video.title, topic: video.topic }, context: contextOf(project), insights: insightsFor(project.id), instruction, mode: current ? 'refine' : 'generate', count: 2, current: current?.content ?? null },
      { signal: ctx.signal, onUsage: track(ctx) },
    );
    ctx.check();
    const usable = out.directions.filter((d) => d.title && d.premise).slice(0, current ? 1 : 2);
    if (!usable.length) throw new Error('No usable direction came back. Nothing was saved; you can retry.');
    const ids = usable.map((content) => addDirection(video, content, 'ai', current?.lineageId).id);
    ctx.setMeta({ directionIds: ids });
    touchProject(project.id);
  });
}

// ---------- Storyboard ----------

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Shots become contiguous, ordered and stably numbered — whatever the model returned. */
export function normaliseShots(shots: Shot[]): Shot[] {
  const sorted = [...shots].sort((a, b) => a.startS - b.startS);
  let cursor = 0;
  return sorted.map((s, n) => {
    const length = Math.max(0.5, round1(s.endS - s.startS) || 3);
    const shot = { ...s, id: `S${String(n + 1).padStart(2, '0')}`, startS: round1(cursor), endS: round1(cursor + length) };
    cursor += length;
    return shot;
  });
}

export function saveVersion(video: Video, label: string): StoryboardVersion {
  if (!video.storyboard) throw new HttpError(409, 'There is no storyboard to save yet.');
  const last = q.all<StoryboardVersion>('SELECT * FROM storyboard_versions WHERE video_id = ? ORDER BY version DESC LIMIT 1', video.id)[0];
  const version: StoryboardVersion = { id: newId('sbv'), videoId: video.id, directionId: video.storyboard.directionId, version: (last?.version ?? 0) + 1, label, storyboard: video.storyboard, createdAt: now() };
  q.insert('storyboard_versions', { ...version, projectId: video.projectId });
  q.update('videos', video.id, { storyboardDirty: false, updatedAt: now() });
  return version;
}

export function generateStoryboard(videoId: string, opts: { targetDurationS: number; aspect: Storyboard['aspect']; language: string; instruction: string; keepEdited: boolean }): Job {
  requireProvider();
  const video = must(q.byId<Video>('videos', videoId), 'Video');
  const project = projectOf(video.projectId);
  const direction = video.approvedDirectionId ? q.byId<Direction>('directions', video.approvedDirectionId) : undefined;
  if (!direction) throw new HttpError(409, 'Approve a direction first.', 'Open a direction and choose “Approve this version”.');
  const context = contextOf(project);
  const locked = opts.keepEdited ? (video.storyboard?.shots.filter((s) => s.edited) ?? []) : [];

  return startJob({ projectId: project.id, type: 'storyboard', targetId: videoId, label: 'Writing the storyboard' }, async (ctx) => {
    const out = await callSkill(
      'storyboard',
      { video: { title: video.title, topic: video.topic }, direction: direction.content, context, targetDurationS: opts.targetDurationS, aspect: opts.aspect, language: opts.language, lockedShots: locked, instruction: opts.instruction },
      { signal: ctx.signal, onUsage: track(ctx) },
    );
    ctx.check();
    if (!out.shots.length) throw new Error('The storyboard came back without shots. Nothing was changed; you can retry.');
    // Edited rows are restored verbatim — the model is asked to keep them, the server guarantees it.
    const lockedById = new Map(locked.map((s) => [s.id, s]));
    const shots = normaliseShots(out.shots.map((s) => (lockedById.has(s.id) ? { ...lockedById.get(s.id)!, startS: s.startS, endS: s.endS } : s)));
    const fresh = must(q.byId<Video>('videos', videoId), 'Video');
    // Never silently overwrite unsaved work: keep it as a version first.
    if (fresh.storyboard && fresh.storyboardDirty) saveVersion(fresh, 'Auto-saved before regeneration');
    const storyboard: Storyboard = {
      brief: out.brief,
      shots,
      mode: context.brand || context.product || context.objective ? 'tailored' : 'generic',
      aspect: opts.aspect,
      directionId: direction.id,
      updatedAt: now(),
    };
    q.update('videos', videoId, { storyboard, storyboardDirty: true, updatedAt: now() });
    touchProject(project.id);
  });
}

// ---------- CSV ----------

const tc = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
};
const cell = (v: string | number) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_HEADERS = ['Shot', 'Start (s)', 'End (s)', 'Timecode', 'Framing / Camera', 'Visual / Action', 'Dialogue / VO', 'On-screen Text', 'Music / SFX', 'Production Notes'];

/** One row per shot, production fields only. UTF-8 BOM so Excel opens Chinese text correctly. */
export function storyboardCsv(storyboard: Storyboard): string {
  const rows = storyboard.shots.map((s) => [s.id, s.startS, s.endS, `${tc(s.startS)}–${tc(s.endS)}`, s.framing, s.visual, s.dialogue, s.onScreenText, s.audio, s.notes].map(cell).join(','));
  return `﻿${[CSV_HEADERS.join(','), ...rows].join('\r\n')}\r\n`;
}

export { resourceCols };
