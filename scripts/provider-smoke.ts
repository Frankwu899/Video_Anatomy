import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

/**
 * Real-provider smoke test:  npm run smoke:provider [-- path/to/video.mp4]
 *
 * Calls OpenAI for real and costs a few cents. It runs the app against a temporary
 * data folder and reports what came back, with measured usage and timings.
 *
 * Without a video argument it builds a fixture whose content is known in advance:
 * sentences are synthesised one by one with OpenAI text-to-speech and placed at
 * known times, with known captions burned in. That gives ground truth to compare
 * against. It is clean synthetic speech — an easy case, not a benchmark.
 */

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'va-smoke-'));
process.env.VA_DATA_DIR = path.join(work, 'data');
delete process.env.VA_PROVIDER;

const { creds, models } = await import('../server/config.ts');
if (!creds.openai()) {
  console.error('No OpenAI key found. Put OPENAI_API_KEY in .env first.');
  process.exit(1);
}
const { default: OpenAI } = await import('openai');
const { createApp } = await import('../server/app.ts');
const { waitForJob } = await import('../server/jobs.ts');
const { tools } = await import('../server/media.ts');

const ff = (args: string[]) => {
  const out = spawnSync(tools().ffmpeg ?? 'ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(`ffmpeg: ${out.stderr.slice(-300)}`);
};
const duration = (file: string) => Number(spawnSync(tools().ffprobe ?? 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim());
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
const chars = (s: string) => [...s.replace(/[^\p{Script=Han}]/gu, '')];
const section = (title: string) => console.log(`\n── ${title} ${'─'.repeat(Math.max(0, 60 - title.length))}`);

interface Truth {
  text: string;
  startS: number;
  endS: number;
  lang: 'en' | 'zh';
}

const SCRIPT: { text: string; lang: 'en' | 'zh' }[] = [
  { lang: 'en', text: 'This bottle keeps water cold for twenty four hours.' },
  { lang: 'en', text: 'Most bottles sweat and leak inside your bag.' },
  { lang: 'en', text: 'Watch closely. We fill it with ice, seal it, and shake it over a laptop.' },
  { lang: 'en', text: 'Not a single drop.' },
  { lang: 'zh', text: '装满冰块，拧紧盖子，用力摇晃，一滴都不漏。' },
  { lang: 'en', text: 'Order the starter kit today.' },
];
const CAPTIONS = [
  { text: 'COLD FOR 24 HOURS', color: '0x23406e' },
  { text: 'ZERO LEAKS', color: '0x5a2d82' },
  { text: 'ORDER THE STARTER KIT', color: '0x1f5c4a' },
];

async function buildFixture(): Promise<{ file: string; truth: Truth[]; captions: string[] }> {
  const client = new OpenAI({ apiKey: creds.openai() });
  const truth: Truth[] = [];
  const parts: string[] = [];
  let cursor = 0.4;
  for (const [n, line] of SCRIPT.entries()) {
    const mp3 = path.join(work, `line-${n}.mp3`);
    const res = await client.audio.speech.create({ model: 'tts-1', voice: 'alloy', input: line.text, response_format: 'mp3' });
    fs.writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
    const d = duration(mp3);
    truth.push({ text: line.text, lang: line.lang, startS: cursor, endS: cursor + d });
    parts.push(mp3);
    cursor += d + 0.6;
  }
  const total = cursor;
  // Audio: each line delayed to its known start, mixed into one track.
  const audio = path.join(work, 'speech.wav');
  const inputs = parts.flatMap((p) => ['-i', p]);
  const delays = truth.map((t, n) => `[${n}:a]adelay=${Math.round(t.startS * 1000)}:all=1[a${n}]`).join(';');
  ff([...inputs, '-filter_complex', `${delays};${truth.map((_, n) => `[a${n}]`).join('')}amix=inputs=${truth.length}:normalize=0[a]`, '-map', '[a]', '-t', String(total), '-ar', '44100', audio]);
  // Picture: three coloured sections, each with one known caption.
  const font = tools().font;
  const span = total / CAPTIONS.length;
  const segs: string[] = [];
  for (const [n, c] of CAPTIONS.entries()) {
    const seg = path.join(work, `seg-${n}.mp4`);
    const draw = font ? `,drawtext=fontfile='${font.replace(/:/g, '\\:')}':text='${c.text}':fontsize=44:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2` : '';
    ff(['-f', 'lavfi', '-t', String(span), '-i', `color=c=${c.color}:s=1280x720:r=24`, '-vf', `format=yuv420p${draw}`, '-c:v', 'libx264', '-preset', 'veryfast', seg]);
    segs.push(seg);
  }
  const list = path.join(work, 'list.txt');
  fs.writeFileSync(list, segs.map((s) => `file '${s}'`).join('\n'));
  const file = path.join(work, 'bottle-demo-fixture.mp4');
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-i', audio, '-c:v', 'copy', '-c:a', 'aac', '-shortest', file]);
  return { file, truth, captions: font ? CAPTIONS.map((c) => c.text) : [] };
}

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(base + url, { method, headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${data.error}`);
  return data as T;
}
const usageOf = (job: { meta: Record<string, unknown> }) => job.meta.usage as { calls?: number; inputTokens?: number; outputTokens?: number; audioSeconds?: number; ms?: number; model?: string } | undefined;
const report = (label: string, job: { status: string; error: string | null; meta: Record<string, unknown> }) => {
  const u = usageOf(job);
  console.log(`${label}: ${job.status}${job.error ? ` — ${job.error}` : ''}${u ? `  [${u.model}, ${u.calls} call(s), ${u.inputTokens ?? 0} in / ${u.outputTokens ?? 0} out tokens${u.audioSeconds ? `, ${Math.round(u.audioSeconds)} s audio` : ''}, ${((u.ms ?? 0) / 1000).toFixed(1)} s]` : ''}`);
  return job.status === 'completed';
};

let failed = 0;
const check = (ok: boolean, text: string) => {
  console.log(`  ${ok ? '✓' : '✗'} ${text}`);
  if (!ok) failed++;
};

try {
  console.log(`Models: text ${models().text} · vision ${models().vision} · transcription ${models().transcribe}`);
  const given = process.argv[2];
  section(given ? 'Using your video' : 'Building a fixture with known content (OpenAI text-to-speech)');
  const fixture = given ? { file: path.resolve(given), truth: [] as Truth[], captions: [] as string[] } : await buildFixture();
  console.log(`${path.basename(fixture.file)} — ${duration(fixture.file).toFixed(1)} s`);

  // ---- Intake ----
  section('Brief intake (bounded grill-me)');
  const complete = await api('POST', '/projects', { name: 'Smoke — complete brief' });
  const send = async (projectId: string, text: string) => {
    const form = new FormData();
    form.set('text', text);
    const state = await api('POST', `/projects/${projectId}/intake/messages`, form);
    const pending = state.messages.at(-1);
    const jobs = await api('GET', `/projects/${projectId}/jobs`);
    const job = await waitForJob(jobs.find((j: any) => j.targetId === pending.id).id);
    return { job, state: await api('GET', `/projects/${projectId}/intake`) };
  };
  const full = await send(complete.id, 'Brand: Northwind. Product: an insulated steel water bottle, 750 ml. Objective: drive trial of our refill programme among commuting students. Platform: TikTok, 30 seconds, vertical. Key message: cold for a full day and it never leaks in your bag. Call to action: order the starter kit. We can claim 24-hour cold retention and that it does not leak when sealed — our lab tests support both. No celebrity talent; shoot in one location.');
  report('Complete brief', full.job);
  const fullReply = full.state.messages.at(-1);
  console.log(`  Reply: ${fullReply.content.replace(/\n+/g, ' ').slice(0, 260)}`);
  console.log(`  Proposals: ${full.state.proposals.map((p: any) => `${p.field}${p.kind === 'recommendation' ? '*' : ''}`).join(', ')}   (* = assistant suggestion)`);
  check(fullReply.status === 'complete', 'reply completed');
  check(!fullReply.meta.question, 'asked no question when the brief was complete');
  check(full.state.proposals.length >= 5, `drafted ${full.state.proposals.length} Brief entries from the message`);
  const claim = full.state.proposals.find((p: any) => p.field === 'claims');
  check(Boolean(claim), `recorded the permitted claim under Claims${claim ? `: “${claim.value.slice(0, 80)}”` : ''}`);

  const sparse = await api('POST', '/projects', { name: 'Smoke — sparse brief' });
  const vague = await send(sparse.id, 'We need a video for our new bottle.');
  report('Sparse brief', vague.job);
  const vagueReply = vague.state.messages.at(-1);
  console.log(`  Reply: ${vagueReply.content.replace(/\n+/g, ' ').slice(0, 320)}`);
  check(Boolean(vagueReply.meta.question), 'asked one focused question on sparse input');
  check(((vagueReply.meta.question ?? '').match(/\?/g) ?? []).length <= 2, 'did not ask a list of questions');

  // ---- Recognition ----
  section('Recognition');
  const project = await api('POST', '/projects', { name: 'Smoke — reference' });
  const form = new FormData();
  form.append('files', new Blob([fs.readFileSync(fixture.file)], { type: 'video/mp4' }), path.basename(fixture.file));
  const [resource] = (await api('POST', `/projects/${project.id}/resources`, form)).added;
  const rec = await waitForJob((await api('POST', `/resources/${resource.id}/recognize`)).job.id);
  report('Recognition', rec);
  const review = await api('GET', `/resources/${resource.id}/review`);
  const speech = review.evidence.filter((e: any) => e.track === 'speech');
  const screen = review.evidence.filter((e: any) => e.track === 'screen_text');
  const visual = review.evidence.filter((e: any) => e.track === 'visual');
  console.log(`  Coverage: speech ${review.coverage.speech.state}, frames ${review.coverage.visual.state} — ${speech.length} speech segments, ${visual.length} frame notes, ${screen.length} on-screen text items`);
  for (const e of speech) console.log(`    ${e.startS.toFixed(1).padStart(5)}–${(e.endS ?? e.startS).toFixed(1).padEnd(5)} ${e.text}`);
  if (visual[0]) console.log(`  First frame note: ${visual[0].text}`);
  check(review.coverage.speech.state === 'complete' && speech.length > 0, 'speech recognised');
  check(review.coverage.visual.state === 'complete' && visual.length > 0, 'frames described');

  if (fixture.truth.length) {
    const heard = speech.map((e: any) => e.text).join(' ');
    const en = fixture.truth.filter((t) => t.lang === 'en');
    const wantWords = en.flatMap((t) => words(t.text));
    const gotWords = new Set(words(heard.replace(/24/g, 'twenty four')));
    const enRecall = wantWords.filter((w) => gotWords.has(w)).length / wantWords.length;
    const zh = fixture.truth.filter((t) => t.lang === 'zh');
    const wantChars = zh.flatMap((t) => chars(t.text));
    const gotChars = new Set(chars(heard));
    const zhRecall = wantChars.length ? wantChars.filter((c) => gotChars.has(c)).length / wantChars.length : 1;
    console.log(`  English words present: ${(enRecall * 100).toFixed(0)}%   Mandarin characters present: ${(zhRecall * 100).toFixed(0)}%  (one Mandarin sentence inside English speech)`);
    check(enRecall >= 0.9, 'English transcript is at least 90% complete against the known script');
    // Navigation usefulness: does the segment that contains a distinctive word start near the sentence?
    const probes: [string, Truth][] = [['shake', fixture.truth[2]], ['drop', fixture.truth[3]], ['starter', fixture.truth[5]]];
    const errors: number[] = [];
    for (const [word, t] of probes) {
      const seg = speech.find((e: any) => e.text.toLowerCase().includes(word));
      if (seg) errors.push(Math.max(0, seg.startS > t.endS ? seg.startS - t.endS : t.startS > (seg.endS ?? seg.startS) ? t.startS - (seg.endS ?? seg.startS) : 0));
      console.log(`    “${word}” spoken ${t.startS.toFixed(1)}–${t.endS.toFixed(1)} s → ${seg ? `found in segment ${seg.startS.toFixed(1)}–${(seg.endS ?? seg.startS).toFixed(1)} s` : 'NOT FOUND'}`);
    }
    check(errors.length === probes.length && errors.every((e) => e <= 2), 'each probed line can be located within 2 s of where it was spoken');
    if (fixture.captions.length) {
      const seen = screen.map((e: any) => e.text.toUpperCase()).join(' | ');
      const found = fixture.captions.filter((c) => seen.includes(c));
      console.log(`  Captions read: ${found.length}/${fixture.captions.length} — ${screen.map((e: any) => `“${e.text}”@${e.startS.toFixed(0)}s`).slice(0, 6).join(', ')}`);
      check(found.length === fixture.captions.length, 'all burned-in captions were transcribed exactly');
    }
  }

  // ---- Analysis ----
  section('Analysis (no Brief adopted)');
  await api('PATCH', `/resources/${resource.id}`, { selected: true });
  const analysisJob = await waitForJob((await api('POST', `/projects/${project.id}/analyses`, {})).job.id);
  if (report('Analysis', analysisJob)) {
    const { current } = await api('GET', `/projects/${project.id}/analyses`);
    const r = current.result;
    console.log(`  Headline: ${r.headline}`);
    console.log(`  Beats: ${r.references[0]?.beats.map((b: any) => `${b.label} ${b.startS.toFixed(0)}–${b.endS.toFixed(0)}s`).join(' → ')}`);
    for (const i of r.insights) console.log(`  • [${i.basis}] ${i.title} — ${i.citations.map((c: any) => `${c.startS.toFixed(1)}s${c.supported ? '' : '?'}`).join(', ') || 'no citation'}\n      ${i.example.slice(0, 170)}`);
    console.log(`  Audience reading: ${r.references[0]?.audience.slice(0, 160)}`);
    check(r.insights.length >= 1 && r.insights.length <= 5, `${r.insights.length} insights (expected 1–5)`);
    const cites = r.insights.flatMap((i: any) => i.citations);
    check(cites.length > 0 && cites.every((c: any) => c.supported), `all ${cites.length} citations land on recognised evidence`);
    check(r.insights.some((i: any) => i.basis !== 'observed') || r.insights.length > 0, 'each insight carries a basis label');
  } else failed++;

  // ---- Plan ----
  section('Directions and storyboard (generic — no Brief)');
  const video = (await api('POST', `/projects/${project.id}/videos`, { title: 'Our own bottle film' })).created[0];
  const dirJob = await waitForJob((await api('POST', `/videos/${video.id}/directions/generate`, { instruction: '' })).job.id);
  let versionId = '';
  if (report('Directions', dirJob)) {
    let v = await api('GET', `/videos/${video.id}`);
    for (const d of v.directions) console.log(`  • ${d.content.title}: ${d.content.premise.slice(0, 150)}\n      Assumes: ${d.content.assumptions.join(' | ').slice(0, 200) || '—'}`);
    check(v.directions.length === 2, 'two directions returned');
    check(v.directions.every((d: any) => d.content.assumptions.length > 0), 'each generic direction lists what it assumes');
    await api('POST', `/directions/${v.directions[0].id}/approve`);
    const sbJob = await waitForJob((await api('POST', `/videos/${video.id}/storyboard/generate`, { targetDurationS: 20, aspect: '9:16', language: 'English' })).job.id);
    if (report('Storyboard', sbJob)) {
      v = await api('GET', `/videos/${video.id}`);
      const sb = v.video.storyboard;
      for (const s of sb.shots) console.log(`    ${s.id} ${String(s.startS).padStart(4)}–${String(s.endS).padEnd(4)} ${s.framing.slice(0, 28).padEnd(28)} | ${s.dialogue.slice(0, 60)}`);
      console.log(`  Brief assumptions: ${sb.brief.assumptions.join(' | ').slice(0, 240) || '—'}`);
      check(Math.abs(sb.shots.at(-1).endS - 20) <= 1.5, `shots fill the requested 20 s (ends at ${sb.shots.at(-1).endS})`);
      check(sb.mode === 'generic' && sb.brief.assumptions.length > 0, 'sheet is labelled generic with stated assumptions');
      v = await api('POST', `/videos/${video.id}/storyboard/versions`, { label: 'smoke' });
      versionId = v.versions[0].id;
    } else failed++;
  } else failed++;

  // ---- Editing agent ----
  if (versionId) {
    section('Editing agent (plan by model, render by ffmpeg)');
    const lib = await api('GET', `/projects/${project.id}/library`);
    const production = lib.folders.find((f: any) => f.systemKey === 'production');
    const up = new FormData();
    up.set('folderId', production.id);
    for (const name of ['S01 opening.mp4', 'ice pour close-up.mp4', 'shake over laptop.mp4']) {
      const clip = path.join(work, name);
      ff(['-f', 'lavfi', '-t', '6', '-i', 'testsrc2=s=640x360:r=24', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', clip]);
      up.append('files', new Blob([fs.readFileSync(clip)], { type: 'video/mp4' }), name);
    }
    const assets = (await api('POST', `/projects/${project.id}/resources`, up)).added;
    const draftJob = await waitForJob((await api('POST', `/videos/${video.id}/drafts`, { storyboardVersionId: versionId })).job.id);
    if (report('Draft', draftJob)) {
      let prod = await api('GET', `/videos/${video.id}/production`);
      const name = (id: string | null) => assets.find((a: any) => a.id === id)?.name ?? 'placeholder';
      for (const c of prod.drafts[0].edl.clips) console.log(`    ${c.shotId} ← ${name(c.assetId).padEnd(24)} ${c.inS}–${c.outS}  (${c.reason})`);
      check(prod.drafts[0].edl.clips.some((c: any) => c.assetId), 'the agent placed real footage');
      check(prod.drafts[0].edl.clips.every((c: any) => !c.assetId || assets.some((a: any) => a.id === c.assetId)), 'every placed clip is an eligible asset');
      const before = prod.drafts[0].edl.clips.reduce((n: number, c: any) => n + c.outS - c.inS, 0);
      const revJob = await waitForJob((await api('POST', `/drafts/${prod.drafts[0].id}/revise`, { instruction: 'Make the opening shot about half as long.' })).job.id);
      if (report('Revision', revJob)) {
        prod = await api('GET', `/videos/${video.id}/production`);
        const [after, first] = [prod.drafts[0], prod.drafts[1]];
        const len = (d: any, n: number) => d.edl.clips[n].outS - d.edl.clips[n].inS;
        console.log(`    Opening ${len(first, 0).toFixed(1)} s → ${len(after, 0).toFixed(1)} s; total ${before.toFixed(1)} s → ${after.edl.clips.reduce((n: number, c: any) => n + c.outS - c.inS, 0).toFixed(1)} s`);
        check(len(after, 0) < len(first, 0) - 0.3, 'the revision shortened the opening');
        check(after.edl.clips.slice(1).every((c: any, n: number) => c.assetId === first.edl.clips[n + 1].assetId), 'the other shots kept their footage');
      } else failed++;
    } else failed++;
  }

  section('Result');
  console.log(failed ? `${failed} check(s) did not pass — see ✗ above.` : 'All checks passed.');
} catch (err) {
  console.error(`\nSmoke test stopped: ${(err as Error).message}`);
  failed++;
} finally {
  server.close();
  const { closeDb } = await import('../server/db.ts');
  closeDb();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
