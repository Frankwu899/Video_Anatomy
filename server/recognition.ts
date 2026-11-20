import type { Coverage, Evidence, Job, RecTask, Resource, TrackCoverage } from '../shared/types.ts';
import { callSkill, mergeUsage, requireProvider, transcribe, type Usage } from './ai/llm.ts';
import { limits } from './config.ts';
import { HttpError, newId, now, q } from './db.ts';
import { isRunning, plainError, startJob, type JobContext } from './jobs.ts';
import { getResource } from './library.ts';
import { audioChunk, frameAt, meanVolume, requireFfmpeg } from './media.ts';

/**
 * Recognition = speech transcript + sampled-frame observations + on-screen text.
 * Work is split into small tasks so a failure costs one chunk, not the source:
 * finished tasks are never re-run and user corrections are never overwritten.
 */

const tasksOf = (resourceId: string) => q.all<RecTask>('SELECT * FROM rec_tasks WHERE resource_id = ? ORDER BY track, idx', resourceId);

export function planTasks(r: Resource) {
  const existing = tasksOf(r.id);
  const duration = r.duration ?? 0;
  const add = (track: RecTask['track'], idx: number, startS: number, endS: number, meta: RecTask['meta'] = {}) =>
    q.insert('rec_tasks', { id: newId('tsk'), resourceId: r.id, projectId: r.projectId, track, idx, startS, endS, status: 'queued', error: null, meta, updatedAt: now() });

  if (r.media.hasAudio && duration > 0 && !existing.some((t) => t.track === 'speech')) {
    const count = Math.max(1, Math.ceil(duration / limits.audioChunkS));
    for (let i = 0; i < count; i++) add('speech', i, i * limits.audioChunkS, Math.min(duration, (i + 1) * limits.audioChunkS));
  }
  if (r.kind === 'video' && r.media.hasVideo !== false && duration > 0 && !existing.some((t) => t.track === 'visual')) {
    const times = frameTimes(duration);
    for (let i = 0, batch = 0; i < times.length; i += limits.framesPerCall, batch++) {
      const frames = times.slice(i, i + limits.framesPerCall);
      add('visual', batch, frames[0], frames[frames.length - 1], { frames });
    }
  }
}

export function frameTimes(duration: number): number[] {
  const count = Math.max(1, Math.min(limits.maxFrames, Math.ceil(duration / 4), Math.max(1, Math.floor(duration))));
  const step = duration / count;
  return Array.from({ length: count }, (_, i) => Math.round((i + 0.5) * step * 100) / 100);
}

export function estimate(r: Resource) {
  const duration = r.duration ?? 0;
  const tasks = tasksOf(r.id);
  const pending = tasks.filter((t) => t.status !== 'done');
  const fresh = tasks.length === 0;
  const frames = fresh ? (r.kind === 'video' ? frameTimes(duration).length : 0) : pending.filter((t) => t.track === 'visual').reduce((n, t) => n + (t.meta.frames?.length ?? 0), 0);
  const audioSeconds = fresh ? (r.media.hasAudio ? duration : 0) : pending.filter((t) => t.track === 'speech').reduce((n, t) => n + (t.endS - t.startS), 0);
  return {
    audioMinutes: Math.round((audioSeconds / 60) * 10) / 10,
    frames,
    visionCalls: Math.ceil(frames / limits.framesPerCall),
    chunkSeconds: limits.audioChunkS,
    remainingOnly: !fresh,
    note: 'Transcription is billed per audio minute and frame reading per image by your AI provider. Finished parts are never sent again.',
  };
}

function trackCoverage(r: Resource, track: RecTask['track'], tasks: RecTask[]): TrackCoverage {
  const mine = tasks.filter((t) => t.track === track);
  const done = mine.filter((t) => t.status === 'done');
  const base = { done: done.length, total: mine.length, missing: [] as TrackCoverage['missing'] };
  if (track === 'speech' && r.media.hasAudio === false) return { ...base, state: 'no_audio_track', note: 'This file has no audio track.' };
  if (!mine.length) return { ...base, state: 'not_run' };
  const missing = mine
    .filter((t) => t.status !== 'done')
    .map((t) => ({ startS: t.startS, endS: t.endS, reason: t.status === 'failed' ? (t.error ?? 'Failed') : t.status === 'stopped' ? 'Stopped' : t.status === 'interrupted' ? 'Interrupted when the app closed' : 'Waiting' }));
  if (mine.some((t) => t.status === 'processing' || t.status === 'queued')) return { ...base, missing, state: 'processing' };
  if (!missing.length) {
    if (track === 'speech' && done.every((t) => t.meta.empty)) {
      const db = (done[0].meta as { meanVolumeDb?: number | null }).meanVolumeDb;
      const loud = db == null ? '' : db < -55 ? ` The audio is very quiet (about ${Math.round(db)} dB), which is consistent with no speech.` : ` The audio is not silent (about ${Math.round(db)} dB) — it may be music, effects, or speech the transcriber missed.`;
      return { ...base, missing, state: 'no_speech_returned', note: `The transcriber returned no text. That does not prove the source has no speech.${loud}` };
    }
    return { ...base, missing, state: 'complete' };
  }
  return { ...base, missing, state: done.length ? 'partial' : 'failed' };
}

export function coverage(r: Resource): Coverage {
  const tasks = tasksOf(r.id);
  return { speech: trackCoverage(r, 'speech', tasks), visual: trackCoverage(r, 'visual', tasks) };
}

export function evidenceOf(resourceId: string) {
  return q.all<Evidence>('SELECT * FROM evidence WHERE resource_id = ? ORDER BY start_s, track', resourceId);
}

function insertEvidence(r: Resource, task: RecTask, rows: Pick<Evidence, 'track' | 'startS' | 'endS' | 'text' | 'timing'>[]) {
  q.tx(() => {
    q.run('DELETE FROM evidence WHERE task_id = ?', task.id);
    for (const row of rows)
      q.insert('evidence', { id: newId('evd'), resourceId: r.id, projectId: r.projectId, taskId: task.id, ...row, originalText: null, editedAt: null });
  });
}

/** When a transcriber gives text without timestamps, spread sentences across the chunk and say so. */
export function approximateSegments(text: string, startS: number, endS: number) {
  const sentences = text.match(/[^.!?。！？\n]+[.!?。！？]?/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const total = sentences.reduce((n, s) => n + s.length, 0) || 1;
  let cursor = startS;
  return sentences.map((s) => {
    const span = ((endS - startS) * s.length) / total;
    const seg = { start: cursor, end: cursor + span, text: s };
    cursor += span;
    return seg;
  });
}

async function runSpeech(r: Resource, task: RecTask, ctx: JobContext, usage: (u: Partial<Usage>) => void) {
  const file = await audioChunk(r, task.idx, task.startS, task.endS, ctx.signal);
  const out = await transcribe(file, task.endS - task.startS, { signal: ctx.signal, onUsage: usage });
  const meta: RecTask['meta'] & { meanVolumeDb?: number | null } = { language: out.language };
  if (out.timing === 'provider') {
    insertEvidence(r, task, out.segments.map((s) => ({ track: 'speech', startS: task.startS + s.start, endS: Math.min(task.endS, task.startS + s.end), text: s.text, timing: 'provider' })));
  } else if (out.text) {
    insertEvidence(r, task, approximateSegments(out.text, task.startS, task.endS).map((s) => ({ track: 'speech', startS: s.start, endS: s.end, text: s.text, timing: 'approximate' })));
  } else {
    meta.empty = true;
    if (task.idx === 0) meta.meanVolumeDb = await meanVolume(r, ctx.signal);
  }
  return meta;
}

async function runVisual(r: Resource, task: RecTask, ctx: JobContext, usage: (u: Partial<Usage>) => void) {
  const times = task.meta.frames ?? [];
  const images: string[] = [];
  for (const t of times) images.push(await frameAt(r, t, ctx.signal));
  const out = await callSkill('frame-observation', { frames: times.map((timeS, index) => ({ index, timeS })), source: r.name }, { signal: ctx.signal, images, onUsage: usage });
  const rows: Pick<Evidence, 'track' | 'startS' | 'endS' | 'text' | 'timing'>[] = [];
  for (const frame of out.frames) {
    const t = times[frame.index];
    if (t === undefined) continue;
    if (frame.visual) rows.push({ track: 'visual', startS: t, endS: null, text: frame.visual, timing: 'sampled' });
    if (frame.screenText) rows.push({ track: 'screen_text', startS: t, endS: null, text: frame.screenText, timing: 'sampled' });
  }
  if (!rows.length) throw new Error('The model returned no observations for these frames.');
  insertEvidence(r, task, rows);
  return task.meta;
}

export function startRecognition(resourceId: string, opts: { then?: (status: string) => void } = {}): Job {
  const r = getResource(resourceId);
  if (r.trashedAt) throw new HttpError(409, 'This file is in Trash.', 'Restore it first.');
  if (r.kind !== 'video' && r.kind !== 'audio') throw new HttpError(409, 'Recognition runs on video and audio files.');
  if (!r.file) throw new HttpError(409, 'This is a link-only record — nothing has been downloaded.', 'Acquire the video or upload the file first.');
  if (!r.duration) throw new HttpError(409, 'The duration of this file could not be read, so it cannot be processed.', 'Check that the file plays, or re-export it as MP4.');
  requireFfmpeg();
  requireProvider();
  if (isRunning('recognition', r.id)) throw new HttpError(409, 'Recognition is already running for this file.');
  planTasks(r);

  return startJob({ projectId: r.projectId, type: 'recognition', targetId: r.id, label: `Recognising “${r.name}”` }, async (ctx) => {
    const todo = tasksOf(r.id).filter((t) => t.status !== 'done');
    let usage: Partial<Usage> = {};
    const onUsage = (u: Partial<Usage>) => {
      usage = mergeUsage(usage, u);
      ctx.setMeta({ usage });
    };
    for (const t of todo) q.update('rec_tasks', t.id, { status: 'queued', error: null, updatedAt: now() });
    let failed = 0;
    for (const [n, task] of todo.entries()) {
      if (ctx.signal.aborted) break;
      const label = task.track === 'speech' ? `Transcribing ${Math.round(task.startS)}–${Math.round(task.endS)} s` : `Reading frames ${n + 1 - todo.filter((t) => t.track === 'speech').length}`;
      ctx.progress(n / todo.length, label);
      q.update('rec_tasks', task.id, { status: 'processing', updatedAt: now() });
      try {
        const meta = task.track === 'speech' ? await runSpeech(r, task, ctx, onUsage) : await runVisual(r, task, ctx, onUsage);
        q.update('rec_tasks', task.id, { status: 'done', error: null, meta, updatedAt: now() });
      } catch (err) {
        if (ctx.signal.aborted) break;
        failed++;
        q.update('rec_tasks', task.id, { status: 'failed', error: plainError(err), updatedAt: now() });
      }
    }
    if (ctx.signal.aborted) {
      q.run(`UPDATE rec_tasks SET status = 'stopped', updated_at = ? WHERE resource_id = ? AND status IN ('queued','processing')`, now(), r.id);
      return 'stopped';
    }
    if (failed === todo.length && todo.length) throw new Error(tasksOf(r.id).find((t) => t.status === 'failed')?.error ?? 'Recognition failed.');
    return failed ? 'partial' : 'completed';
  }, { onSettled: (status) => opts.then?.(status) });
}
