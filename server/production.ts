import fs from 'node:fs';
import path from 'node:path';
import type { Draft, Edl, Folder, Generation, Job, Resource, StoryboardVersion, Video } from '../shared/types.ts';
import { planEdit, reviseEdit, type PlanAsset, type PlanInput, type PlanOut } from './ai/edl.ts';
import { callSkill, mergeUsage, type Usage } from './ai/llm.ts';
import { cacheDir, creds, paths, providerName, readSettings } from './config.ts';
import { HttpError, must, newId, now, q, touchProject } from './db.ts';
import { startJob, type JobContext } from './jobs.ts';
import { addResourceFromFile, getResource, resourceCols, systemFolder, uniqueName } from './library.ts';
import { probe, requireFfmpeg, resourcePath, run } from './media.ts';

/**
 * Optional AI production (PRD M10): generate missing material, and let the editing
 * agent assemble a draft from eligible assets. Planning is a reasoning step; rendering
 * is a predictable ffmpeg pipeline that executes the plan exactly.
 */

const SIZES: Record<Edl['aspect'], [number, number]> = { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [720, 720] };

export function eligibleAssets(projectId: string): Resource[] {
  return q.all<Resource>(
    `SELECT ${resourceCols} FROM resources WHERE project_id = ? AND trashed_at IS NULL AND production_use = 1 AND file IS NOT NULL AND kind IN ('video','image','audio') ORDER BY created_at`,
    projectId,
  );
}

function subfolder(projectId: string, name: string): Folder {
  const parent = systemFolder(projectId, 'production');
  const existing = q.get<Folder>('SELECT * FROM folders WHERE project_id = ? AND parent_id = ? AND name = ? AND trashed_at IS NULL', projectId, parent.id, name);
  if (existing) return existing;
  const folder: Folder = { id: newId('fld'), projectId, parentId: parent.id, name: uniqueName('folder', projectId, parent.id, name), systemKey: null, createdAt: now(), trashedAt: null, trashBatch: null };
  q.insert('folders', folder);
  return folder;
}

// ---------- Editing agent ----------

function toPlanAsset(r: Resource): PlanAsset {
  return { id: r.id, name: r.name, kind: r.kind as PlanAsset['kind'], durationS: r.duration, shotId: r.source.shotId, description: r.source.label };
}

/** The agent's plan is checked against what really exists before anything is rendered. */
export function validateEdl(plan: PlanOut, version: StoryboardVersion, assets: Resource[]): { edl: Edl; notes: string[] } {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const shots = new Map(version.storyboard.shots.map((s) => [s.id, s]));
  const notes = [...plan.notes];
  const clips = plan.clips
    .filter((c) => shots.has(c.shotId))
    .map((c) => {
      const shot = shots.get(c.shotId)!;
      const planned = Math.max(0.5, shot.endS - shot.startS);
      let asset = c.assetId ? byId.get(c.assetId) : undefined;
      if (c.assetId && (!asset || asset.kind === 'audio')) {
        notes.push(`${c.shotId}: the planned asset is not available for production, so a placeholder is shown.`);
        asset = undefined;
      }
      let inS = Math.max(0, c.inS);
      let outS = c.outS > inS ? c.outS : inS + planned;
      if (asset?.kind === 'video' && asset.duration) {
        inS = Math.min(inS, Math.max(0, asset.duration - 0.4));
        outS = Math.min(outS, asset.duration);
      } else {
        inS = 0;
        outS = Math.max(0.5, c.outS - c.inS || planned);
      }
      if (outS - inS < 0.4) outS = inS + 0.4;
      // On-screen text always comes from the saved plan — the agent cannot introduce new copy.
      return { shotId: c.shotId, assetId: asset?.id ?? null, inS: Math.round(inS * 100) / 100, outS: Math.round(outS * 100) / 100, text: shot.onScreenText, reason: c.reason };
    });
  if (!clips.length) throw new Error('The edit plan contained no usable shots.');
  const music = plan.musicAssetId ? byId.get(plan.musicAssetId) : undefined;
  return { edl: { aspect: version.storyboard.aspect, clips, musicAssetId: music?.kind === 'audio' ? music.id : null, keepClipAudio: plan.keepClipAudio }, notes: [...new Set(notes)] };
}

function wrap(text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    // CJK text has no spaces: hard-wrap long tokens.
    const parts = word.length > width ? (word.match(new RegExp(`.{1,${width}}`, 'gu')) ?? [word]) : [word];
    for (const part of parts) {
      if ((line + ' ' + part).trim().length > width && line) {
        lines.push(line);
        line = part;
      } else line = (line + ' ' + part).trim();
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4).join('\n');
}

const ffPath = (p: string) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

export async function renderEdl(projectId: string, edl: Edl, version: StoryboardVersion, out: string, ctx?: JobContext): Promise<string[]> {
  const t = requireFfmpeg();
  const notes: string[] = [];
  const [w, h] = SIZES[edl.aspect] ?? SIZES['9:16'];
  const work = path.join(cacheDir(projectId), `render-${newId('drf')}`);
  fs.mkdirSync(work, { recursive: true });
  const canText = t.drawtext && Boolean(t.font);
  if (!canText && edl.clips.some((c) => c.text)) notes.push('On-screen text was not burned in: this ffmpeg build has no text renderer or no font was found. The text is still in the storyboard.');
  const shots = new Map(version.storyboard.shots.map((s) => [s.id, s]));
  const segments: string[] = [];
  try {
    for (const [n, clip] of edl.clips.entries()) {
      ctx?.check();
      ctx?.progress(0.25 + (0.6 * n) / edl.clips.length, `Rendering ${clip.shotId}`);
      const asset = clip.assetId ? getResource(clip.assetId) : null;
      const dur = Math.max(0.4, clip.outS - clip.inS);
      const seg = path.join(work, `seg-${String(n).padStart(3, '0')}.mp4`);
      const args: string[] = ['-y'];
      let hasAudio = false;
      if (asset?.kind === 'video') {
        args.push('-ss', String(clip.inS), '-t', String(dur), '-i', resourcePath(asset));
        hasAudio = Boolean(asset.media.hasAudio) && edl.keepClipAudio;
      } else if (asset?.kind === 'image') {
        args.push('-loop', '1', '-t', String(dur), '-i', resourcePath(asset));
      } else {
        args.push('-f', 'lavfi', '-t', String(dur), '-i', `color=c=0x2b2647:s=${w}x${h}:r=30`);
      }
      args.push('-f', 'lavfi', '-t', String(dur), '-i', 'anullsrc=r=44100:cl=stereo');
      const filters = [`scale=${w}:${h}:force_original_aspect_ratio=increase`, `crop=${w}:${h}`, 'fps=30', 'format=yuv420p'];
      const draw = (text: string, size: number, y: string, box: boolean, file: string) => {
        fs.writeFileSync(file, text);
        filters.push(
          `drawtext=fontfile='${ffPath(t.font!)}':textfile='${ffPath(file)}':fontsize=${size}:fontcolor=white:line_spacing=8:x=(w-text_w)/2:y=${y}${box ? ':box=1:boxcolor=black@0.5:boxborderw=18' : ''}`,
        );
      };
      if (canText && !asset) {
        const shot = shots.get(clip.shotId);
        draw(wrap(`${clip.shotId} — placeholder\n${shot?.visual ?? ''}`, w > h ? 46 : 26), Math.round(h / 30), '(h-text_h)/2', false, path.join(work, `slate-${n}.txt`));
      }
      if (canText && clip.text) draw(wrap(clip.text, w > h ? 40 : 22), Math.round(h / 24), 'h*0.76-text_h/2', true, path.join(work, `text-${n}.txt`));
      args.push('-vf', filters.join(','), '-map', '0:v:0', '-map', hasAudio ? '0:a:0' : '1:a:0');
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-t', String(dur), '-video_track_timescale', '15360', seg);
      await run(t.ffmpeg, args, { signal: ctx?.signal });
      segments.push(seg);
    }
    ctx?.progress(0.88, 'Joining shots');
    const list = path.join(work, 'list.txt');
    fs.writeFileSync(list, segments.map((s) => `file '${s.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const joined = path.join(work, 'joined.mp4');
    await run(t.ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', joined], { signal: ctx?.signal });
    const music = edl.musicAssetId ? getResource(edl.musicAssetId) : null;
    if (music) {
      ctx?.progress(0.94, 'Adding music');
      await run(
        t.ffmpeg,
        ['-y', '-i', joined, '-stream_loop', '-1', '-i', resourcePath(music), '-filter_complex', '[1:a]volume=0.25[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out],
        { signal: ctx?.signal },
      );
    } else fs.copyFileSync(joined, out);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return notes;
}

export function startDraft(videoId: string, opts: { storyboardVersionId: string; assetIds?: string[]; instruction?: string; parentId?: string }): { job: Job; draft: Draft } {
  requireFfmpeg();
  const video = must(q.byId<Video>('videos', videoId), 'Video');
  const version = must(q.byId<StoryboardVersion>('storyboard_versions', opts.storyboardVersionId), 'Saved storyboard version');
  const parent = opts.parentId ? must(q.byId<Draft>('drafts', opts.parentId), 'Draft') : null;
  const all = eligibleAssets(video.projectId);
  const assets = opts.assetIds ? all.filter((a) => opts.assetIds!.includes(a.id)) : all;
  const last = q.all<Draft>('SELECT * FROM drafts WHERE video_id = ? ORDER BY version DESC LIMIT 1', videoId)[0];
  const draft: Draft = {
    id: newId('drf'), projectId: video.projectId, videoId, storyboardVersionId: version.id, version: (last?.version ?? 0) + 1,
    instruction: opts.instruction ?? '', edl: null, notes: [], status: 'processing', error: null, resourceId: null, parentId: parent?.id ?? null, createdAt: now(),
  };
  q.insert('drafts', draft);

  const job = startJob(
    { projectId: video.projectId, type: 'draft', targetId: draft.id, label: parent ? `Revising draft v${parent.version}` : 'Assembling a draft' },
    async (ctx) => {
      ctx.progress(0.05, 'Planning the edit');
      const input: PlanInput = {
        shots: version.storyboard.shots.map(({ id, startS, endS, visual, dialogue, onScreenText, audio }) => ({ id, startS, endS, visual, dialogue, onScreenText, audio })),
        assets: assets.map(toPlanAsset),
        aspect: version.storyboard.aspect,
        // Carry the editor's own notes forward, not the measurements of the previous render.
        current: parent?.edl ? { ...parent.edl, notes: parent.notes.filter((n) => !/^(Draft runs|Planned with|On-screen text was not burned)/.test(n)) } : null,
        instruction: opts.instruction,
      };
      let plan: PlanOut;
      const extra: string[] = [];
      if (providerName() === 'none') {
        // Useful without any AI provider: built-in rules plan the edit (PRD §11.1 "useful behaviour when unavailable").
        plan = parent ? reviseEdit(input) : planEdit(input);
        extra.push('Planned with built-in rules because no AI provider is configured.');
      } else {
        let usage: Partial<Usage> = {};
        plan = await callSkill('editing-agent', input, { signal: ctx.signal, onUsage: (u) => ctx.setMeta({ usage: (usage = mergeUsage(usage, u)) }) });
      }
      ctx.check();
      const { edl, notes } = validateEdl(plan, version, assets);
      q.update('drafts', draft.id, { edl, notes: [...notes, ...extra] });
      const tmp = path.join(paths.tmp, `${draft.id}.mp4`);
      const renderNotes = await renderEdl(video.projectId, edl, version, tmp, ctx);
      ctx.check();
      const info = await probe(tmp);
      const planned = version.storyboard.shots.at(-1)?.endS ?? 0;
      const check = info?.duration ? [`Draft runs ${info.duration.toFixed(1)} s; the plan is ${planned.toFixed(1)} s.`] : [];
      const resource = await addResourceFromFile({
        projectId: video.projectId,
        folderId: subfolder(video.projectId, 'Drafts').id,
        tmpPath: tmp,
        name: `${video.title} — draft v${draft.version}.mp4`.replace(/[\\/:*?"<>|]/g, ' '),
        mime: 'video/mp4',
        origin: 'draft',
        source: { videoId, storyboardVersionId: version.id, label: `Agent-edited draft v${draft.version}` },
        productionUse: false,
      });
      q.update('drafts', draft.id, { status: 'completed', resourceId: resource.id, notes: [...new Set([...notes, ...extra, ...renderNotes, ...check])] });
      touchProject(video.projectId);
    },
    { onSettled: (status, error) => status !== 'completed' && q.update('drafts', draft.id, { status: status === 'stopped' ? 'stopped' : 'failed', error }) },
  );
  return { job, draft };
}

// ---------- Video generation (Higgsfield) ----------

export const HIGGSFIELD_DEFAULTS = { baseUrl: 'https://api.higgsfield.ai', textToVideoModel: 'alibaba/wan-3.0-prime/text-to-video' };

export function higgsfieldConfig() {
  const s = readSettings().higgsfield ?? {};
  return { baseUrl: (s.baseUrl || HIGGSFIELD_DEFAULTS.baseUrl).replace(/\/$/, ''), model: (s.textToVideoModel || HIGGSFIELD_DEFAULTS.textToVideoModel).replace(/^\//, ''), ready: Boolean(creds.higgsfieldId() && creds.higgsfieldSecret()) };
}

function findVideoUrl(value: unknown, depth = 0): string | null {
  if (!value || depth > 5) return null;
  if (typeof value === 'string') return /^https?:\/\/\S+\.(mp4|mov|webm)(\?\S*)?$/i.test(value) ? value : null;
  if (typeof value !== 'object') return null;
  const obj = value as Record<string, unknown>;
  const direct = (obj.video as { url?: unknown } | undefined)?.url;
  if (typeof direct === 'string') return direct;
  for (const v of Object.values(obj)) {
    const found = findVideoUrl(v, depth + 1);
    if (found) return found;
  }
  return null;
}

async function hf(url: string, init: RequestInit & { signal?: AbortSignal }) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Key ${creds.higgsfieldId()}:${creds.higgsfieldSecret()}`, 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers ?? {}) } });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const detail = typeof body.detail === 'string' ? body.detail : typeof body.message === 'string' ? body.message : '';
    if (res.status === 401 || res.status === 403) throw new Error('Higgsfield rejected the API key pair. Check the key ID and secret in Settings.');
    if (res.status === 402) throw new Error('The Higgsfield API balance is too low for this request. The API has its own balance — website plan credits are not used.');
    if (res.status === 404) throw new Error('Higgsfield does not recognise this model path. Check the model in Settings against the model page in the Higgsfield API docs.');
    throw new Error(`Higgsfield returned an error (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ''}.`);
  }
  return body;
}

export function startGeneration(videoId: string, opts: { storyboardVersionId: string; shotId: string; prompt: string; durationS?: number }): { job: Job; generation: Generation } {
  const video = must(q.byId<Video>('videos', videoId), 'Video');
  const version = must(q.byId<StoryboardVersion>('storyboard_versions', opts.storyboardVersionId), 'Saved storyboard version');
  const shot = must(version.storyboard.shots.find((s) => s.id === opts.shotId), 'Shot');
  const cfg = higgsfieldConfig();
  const demo = providerName() === 'mock';
  if (!cfg.ready && !demo)
    throw new HttpError(424, 'Video generation is not connected.', 'Add a Higgsfield API key ID and secret in Settings. You can still assemble a draft from your own footage.');
  const prompt = opts.prompt.trim();
  if (!prompt) throw new HttpError(400, 'Describe what the clip should show.');
  const params = { aspect_ratio: version.storyboard.aspect, ...(opts.durationS ? { duration: opts.durationS } : {}) };
  const generation: Generation = {
    id: newId('gen'), projectId: video.projectId, videoId, storyboardVersionId: version.id, shotId: shot.id, provider: demo ? 'demo' : 'higgsfield', model: demo ? 'synthetic test clip' : cfg.model,
    prompt, params, status: 'processing', providerRequestId: null, error: null, resourceId: null, createdAt: now(),
  };
  q.insert('generations', generation);

  const job = startJob(
    { projectId: video.projectId, type: 'generation', targetId: generation.id, label: `Generating clip for ${shot.id}` },
    async (ctx) => {
      const tmp = path.join(paths.tmp, `${generation.id}.mp4`);
      if (demo) {
        // Demo mode: a labelled synthetic clip. No provider is called and nothing is charged.
        const t = requireFfmpeg();
        const [w, h] = SIZES[version.storyboard.aspect];
        const dur = Math.max(2, Math.min(8, shot.endS - shot.startS + 1));
        await run(t.ffmpeg, ['-y', '-f', 'lavfi', '-t', String(dur), '-i', `testsrc2=s=${w}x${h}:r=30`, '-f', 'lavfi', '-t', String(dur), '-i', 'sine=f=330:r=44100', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', tmp], { signal: ctx.signal });
      } else {
        ctx.progress(0.05, 'Submitting to Higgsfield');
        const submit = await hf(`${cfg.baseUrl}/${cfg.model}`, { method: 'POST', body: JSON.stringify({ prompt, ...params }), headers: { 'Idempotency-Key': generation.id }, signal: ctx.signal });
        const requestId = String(submit.request_id ?? submit.id ?? '');
        const statusUrl = typeof submit.status_url === 'string' ? submit.status_url : `${cfg.baseUrl}/requests/${requestId}/status`;
        const cancelUrl = typeof submit.cancel_url === 'string' ? submit.cancel_url : null;
        if (!requestId) throw new Error('Higgsfield accepted the request but returned no request id.');
        q.update('generations', generation.id, { providerRequestId: requestId });
        let result: Record<string, unknown> = submit;
        for (let n = 0; n < 240; n++) {
          const status = String(result.status ?? '').toLowerCase();
          if (status === 'completed') break;
          if (status === 'failed') throw new Error('Higgsfield could not generate this clip. Per their documentation failed requests are not charged; check your API dashboard.');
          if (status === 'nsfw') throw new Error('Higgsfield declined this prompt under its content policy. Reword the prompt and try again.');
          if (status === 'canceled' || status === 'cancelled') throw new Error('The request was cancelled at Higgsfield.');
          ctx.progress(Math.min(0.85, 0.1 + n * 0.01), status === 'queued' ? 'Queued at Higgsfield' : 'Generating');
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 5000);
            ctx.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
          });
          if (ctx.signal.aborted) {
            // Cancelling only works while queued; a started request may still be charged.
            if (cancelUrl) await hf(cancelUrl, { method: 'POST' }).catch(() => undefined);
            ctx.check();
          }
          result = await hf(statusUrl, { method: 'GET', signal: ctx.signal });
        }
        const url = findVideoUrl(result);
        if (!url) throw new Error('Higgsfield finished but no video link was found in the response. Check the request in your Higgsfield API dashboard.');
        ctx.progress(0.9, 'Downloading the clip');
        const file = await fetch(url, { signal: ctx.signal });
        if (!file.ok) throw new Error('The generated clip could not be downloaded. It may still be available in your Higgsfield dashboard.');
        fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
      }
      ctx.check();
      const resource = await addResourceFromFile({
        projectId: video.projectId,
        folderId: subfolder(video.projectId, 'Generated').id,
        tmpPath: tmp,
        name: `${shot.id} generated ${generation.id.slice(-4)}.mp4`,
        mime: 'video/mp4',
        origin: 'generated',
        source: { videoId, storyboardVersionId: version.id, shotId: shot.id, label: `AI-generated for ${shot.id}: ${prompt.slice(0, 120)}`, note: demo ? 'Synthetic demo clip' : `Higgsfield · ${cfg.model}` },
        productionUse: true,
      });
      q.update('generations', generation.id, { status: 'completed', resourceId: resource.id });
      touchProject(video.projectId);
    },
    { onSettled: (status, error) => status !== 'completed' && q.update('generations', generation.id, { status: status === 'stopped' ? 'stopped' : 'failed', error }) },
  );
  return { job, generation };
}
