import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, cleanup, dataDir, download, fileForm, makeVideo, ok, probeDuration, restartServer, settle, startServer, stopServer } from './helpers.ts';

/**
 * Behaviour tests for the acceptance scenarios in docs/PRD.md §12.
 * These run against the synthetic Demo provider: they prove the workflow,
 * persistence and recovery rules — not the quality of any real model.
 */

let refA = '';
let refB = '';
let clip1 = '';
let clip2 = '';

beforeAll(async () => {
  refA = makeVideo('reference-a.mp4', 10);
  refB = makeVideo('reference-b.mp4', 6);
  clip1 = makeVideo('S01 kitchen wide.mp4', 6, { size: '640x360' });
  clip2 = makeVideo('broll hands.mp4', 5, { size: '640x360', audio: false });
  await startServer();
});

afterAll(async () => {
  await stopServer();
  cleanup();
});

const state: Record<string, any> = {};

async function upload(projectId: string, files: string[], folderId?: string) {
  const data = await ok('POST', `/projects/${projectId}/resources`, fileForm(files.map((p) => ({ path: p })), folderId ? { folderId } : {}));
  return data.added as any[];
}

describe('projects and reusable context (M1)', () => {
  it('creates a project with the four starting folders', async () => {
    const project = await ok('POST', '/projects', { name: 'Bottle launch' });
    state.p1 = project.id;
    const lib = await ok('GET', `/projects/${project.id}/library`);
    expect(lib.folders.map((f: any) => f.name).sort()).toEqual(['Documents', 'Inbox', 'Production Assets', 'References']);
  });

  it('reuses context in an independent project without assignment fields or approvals (scenario 3)', async () => {
    await ok('PUT', `/projects/${state.p1}/brief/product`, { value: 'Insulated steel bottle' });
    await ok('PUT', `/projects/${state.p1}/brief/brand`, { value: 'Northwind' });
    await ok('PUT', `/projects/${state.p1}/brief/objective`, { value: 'Launch awareness' });
    const second = await ok('POST', '/projects', { name: 'Bottle retention', sourceProjectId: state.p1 });
    state.p2 = second.id;
    expect(Object.keys(second.brief.fields).sort()).toEqual(['brand', 'product']);
    expect(second.brief.fields.product.copiedFrom).toBe('Bottle launch');
    expect(second.origin.kind).toBe('context');
    // Changing the copy leaves the original untouched.
    await ok('PUT', `/projects/${second.id}/brief/product`, { value: 'Insulated steel bottle, 750 ml' });
    await ok('PUT', `/projects/${second.id}/brief/objective`, { value: 'Repeat purchase' });
    const first = (await ok('GET', `/projects/${state.p1}`)).project;
    expect(first.brief.fields.product.value).toBe('Insulated steel bottle');
    expect(first.brief.fields.objective.value).toBe('Launch awareness');
    const plan = await ok('GET', `/projects/${second.id}/plan`);
    expect(plan.videos).toHaveLength(0);
  });

  it('searches, renames and duplicates', async () => {
    await ok('PATCH', `/projects/${state.p2}`, { name: 'Bottle retention Q3' });
    const found = await ok('GET', '/projects?q=retention');
    expect(found.map((p: any) => p.name)).toEqual(['Bottle retention Q3']);
    const copy = await ok('POST', `/projects/${state.p2}/duplicate`);
    expect(copy.name).toBe('Bottle retention Q3 copy');
    expect(copy.id).not.toBe(state.p2);
    await ok('POST', '/trash/move', { type: 'project', id: copy.id });
    await ok('POST', '/trash/purge', { type: 'project', id: copy.id });
  });
});

describe('bounded grill-me intake (M2, scenarios 2 and 14)', () => {
  const lastAssistant = (intake: any) => intake.messages.filter((m: any) => m.role === 'assistant').at(-1);

  async function send(projectId: string, text: string, extra: Record<string, string> = {}) {
    const form = new FormData();
    form.set('text', text);
    for (const [k, v] of Object.entries(extra)) form.set(k, v);
    const posted = await ok('POST', `/projects/${projectId}/intake/messages`, form);
    const pending = lastAssistant(posted);
    const { waitForAllJobs } = await import('../server/jobs.ts');
    await waitForAllJobs();
    return { pendingId: pending.id, intake: await ok('GET', `/projects/${projectId}/intake`) };
  }

  it('asks nothing when the assignment is complete and offers a draft', async () => {
    const project = await ok('POST', '/projects', { name: 'Complete brief' });
    state.p3 = project.id;
    const { intake } = await send(project.id, ['Objective: drive trial sign-ups', 'Platform: TikTok', 'Audience for this video: students', 'Call to action: start a free trial', 'Key message: set up in one minute'].join('\n'));
    const reply = lastAssistant(intake);
    expect(reply.status).toBe('complete');
    expect(reply.meta.question).toBeNull();
    expect(reply.meta.draftReady).toBe(true);
    expect(intake.proposals.map((p: any) => p.field)).toEqual(expect.arrayContaining(['objective', 'platform', 'targetAudience', 'cta', 'keyMessage']));
    // Nothing becomes project context until it is adopted.
    expect(Object.keys(intake.brief.fields)).toHaveLength(0);
    const objective = intake.proposals.find((p: any) => p.field === 'objective');
    const adopted = await ok('POST', `/proposals/${objective.id}/adopt`, {});
    expect(adopted.brief.fields.objective.value).toBe('drive trial sign-ups');
    // A recommendation stays labelled as the assistant's suggestion.
    expect(intake.proposals.find((p: any) => p.field === 'format').kind).toBe('recommendation');
    const dismissed = await ok('DELETE', `/proposals/${intake.proposals.find((p: any) => p.field === 'format').id}`);
    expect(dismissed.proposals.some((p: any) => p.field === 'format')).toBe(false);
  });

  it('never asks more than two proactive questions on sparse input', async () => {
    const project = await ok('POST', '/projects', { name: 'Sparse brief' });
    const questions: (string | null)[] = [];
    for (const text of ['hi there team', 'not sure yet really', 'still thinking it over', 'ok what now then']) {
      const { intake } = await send(project.id, text);
      questions.push(lastAssistant(intake).meta.question);
    }
    expect(questions.filter(Boolean)).toHaveLength(2);
    expect(questions.slice(2)).toEqual([null, null]);
    // The user can still ask for deeper questioning explicitly.
    const { intake } = await send(project.id, 'ask me more', { deeper: '1' });
    expect(lastAssistant(intake).meta.question).toBeTruthy();
  });

  it('Stop keeps the user turn and never modifies the project; Retry reuses the saved turn', async () => {
    const { mockControls } = await import('../server/ai/mock.ts');
    const project = await ok('POST', '/projects', { name: 'Stop and retry' });
    mockControls.delayMs = 400;
    const form = new FormData();
    form.set('text', 'Objective: explain the refill programme');
    const posted = await ok('POST', `/projects/${project.id}/intake/messages`, form);
    const pending = lastAssistant(posted);
    expect(pending.status).toBe('pending');
    await ok('POST', `/messages/${pending.id}/stop`);
    const { waitForAllJobs } = await import('../server/jobs.ts');
    await waitForAllJobs();
    mockControls.delayMs = 0;
    let intake = await ok('GET', `/projects/${project.id}/intake`);
    expect(lastAssistant(intake).status).toBe('stopped');
    expect(intake.proposals).toHaveLength(0);
    expect(intake.messages.filter((m: any) => m.role === 'user')).toHaveLength(1);
    await ok('POST', `/messages/${pending.id}/retry`, {});
    await waitForAllJobs();
    intake = await ok('GET', `/projects/${project.id}/intake`);
    expect(intake.messages.filter((m: any) => m.role === 'user')).toHaveLength(1);
    expect(lastAssistant(intake).status).toBe('complete');
    expect(intake.proposals.some((p: any) => p.field === 'objective')).toBe(true);
  });

  it('reads text attachments and says when a file is only stored', async () => {
    const txt = path.join(dataDir, 'brief.txt');
    fs.writeFileSync(txt, 'Brand: Aster\nProduct: Refill pouches');
    const unknown = path.join(dataDir, 'deck.pptx');
    fs.writeFileSync(unknown, 'not really a deck');
    const form = fileForm([{ path: txt, type: 'text/plain' }, { path: unknown, type: 'application/octet-stream' }], { text: 'See attached' });
    const posted = await ok('POST', `/projects/${state.p3}/intake/messages`, form);
    const user = posted.messages.filter((m: any) => m.role === 'user').at(-1);
    expect(user.attachments.map((a: any) => a.textStatus)).toEqual(['read', 'stored']);
    expect(user.attachments[1].note).toMatch(/Paste the relevant text/);
    const { waitForAllJobs } = await import('../server/jobs.ts');
    await waitForAllJobs();
    const intake = await ok('GET', `/projects/${state.p3}/intake`);
    const brand = intake.proposals.find((p: any) => p.field === 'brand');
    expect(brand.value).toBe('Aster');
    expect(brand.source).toBe('Attachment');
    // Attachments land in Documents, a disclosed destination.
    const lib = await ok('GET', `/projects/${state.p3}/library`);
    const documents = lib.folders.find((f: any) => f.systemKey === 'documents');
    expect(lib.resources.filter((r: any) => r.folderId === documents.id)).toHaveLength(2);
  });
});

describe('library and Trash (M4, scenarios 6 and 7)', () => {
  it('uploads to Inbox by default and reads metadata without guessing purpose', async () => {
    const [a] = await upload(state.p1, [refA]);
    state.refA = a.id;
    const lib = await ok('GET', `/projects/${state.p1}/library`);
    const inbox = lib.folders.find((f: any) => f.systemKey === 'inbox');
    expect(a.folderId).toBe(inbox.id);
    expect(a.kind).toBe('video');
    expect(Math.round(a.duration)).toBe(10);
    expect(a.selected).toBe(false);
    expect(a.productionUse).toBe(false);
  });

  it('trashes a folder with its contents, restores it, and removes it permanently', async () => {
    let lib = await ok('POST', `/projects/${state.p1}/folders`, { name: 'Competitors' });
    const folder = lib.folders.find((f: any) => f.name === 'Competitors');
    const [b] = await upload(state.p1, [refB], folder.id);
    const impact = await ok('GET', `/trash/impact?type=folder&id=${folder.id}`);
    expect(impact.lines[0]).toMatch(/1 file/);
    await ok('POST', '/trash/move', { type: 'folder', id: folder.id });
    lib = await ok('GET', `/projects/${state.p1}/library`);
    expect(lib.resources.some((r: any) => r.id === b.id)).toBe(false);
    let trash = await ok('GET', `/projects/${state.p1}/trash`);
    expect(trash.folders.map((f: any) => f.name)).toEqual(['Competitors']);
    expect(trash.resources).toHaveLength(0); // contents travel with the folder

    // A same-named folder created meanwhile forces a visible rename on restore.
    await ok('POST', `/projects/${state.p1}/folders`, { name: 'Competitors' });
    const restored = await ok('POST', '/trash/restore', { type: 'folder', id: folder.id });
    expect(restored.note).toMatch(/restored as “Competitors \(restored\)”/);
    lib = await ok('GET', `/projects/${state.p1}/library`);
    expect(lib.resources.find((r: any) => r.id === b.id).folderId).toBe(folder.id);

    await ok('POST', '/trash/move', { type: 'folder', id: folder.id });
    await ok('POST', '/trash/purge', { type: 'folder', id: folder.id });
    trash = await ok('GET', `/projects/${state.p1}/trash`);
    expect(trash.folders).toHaveLength(0);
    expect((await api('GET', `/resources/${b.id}/review`)).status).toBe(404);
    expect(fs.existsSync(path.join(dataDir, 'projects', state.p1, 'media', b.file))).toBe(false);
  });

  it('keeps Chinese file names intact and serves data stored under a dot-directory', async () => {
    const named = path.join(dataDir, '参考视频 一.mp4');
    fs.copyFileSync(refB, named);
    const [added] = await upload(state.p1, [named]);
    expect(added.name).toBe('参考视频 一.mp4');
    expect((await download(`/resources/${added.id}/file`)).length).toBe(fs.statSync(refB).size);
    await ok('POST', '/trash/move', { type: 'resource', id: added.id });
    await ok('POST', '/trash/purge', { type: 'resource', id: added.id });
  });

  it('refuses requests that do not come from this computer’s own pages', async () => {
    const { default: http } = await import('node:http');
    const url = new URL((await import('./helpers.ts')).baseUrl());
    const status = await new Promise<number>((resolve) => {
      http.get({ host: url.hostname, port: url.port, path: '/api/projects', headers: { Host: 'evil.example.com' } }, (res) => (res.resume(), resolve(res.statusCode ?? 0)));
    });
    expect(status).toBe(403);
    const crossOrigin = await fetch(`${url.origin}/api/projects`, { headers: { Origin: 'https://evil.example.com' } });
    expect(crossOrigin.status).toBe(403);
  });

  it('keeps starting folders in place', async () => {
    const lib = await ok('GET', `/projects/${state.p1}/library`);
    const inbox = lib.folders.find((f: any) => f.systemKey === 'inbox');
    const res = await api('POST', '/trash/move', { type: 'folder', id: inbox.id });
    expect(res.status).toBe(409);
  });
});

describe('recognition and recovery (M5, scenario 4)', () => {
  it('keeps the finished parts when one audio chunk fails, and retries only the missing part', async () => {
    const { mockControls } = await import('../server/ai/mock.ts');
    const before = await ok('GET', `/resources/${state.refA}/review`);
    expect(before.coverage.speech.state).toBe('not_run');
    expect(before.estimate.audioMinutes).toBeGreaterThan(0);

    mockControls.failTranscriptions = 1; // the first of three 4-second chunks fails
    const { job } = await ok('POST', `/resources/${state.refA}/recognize`);
    expect((await settle(job.id)).status).toBe('partial');
    let review = await ok('GET', `/resources/${state.refA}/review`);
    expect(review.coverage.speech.state).toBe('partial');
    expect(review.coverage.speech.missing).toHaveLength(1);
    expect(review.coverage.speech.missing[0].startS).toBe(0);
    expect(review.coverage.visual.state).toBe('complete');
    const speech = review.evidence.filter((e: any) => e.track === 'speech');
    expect(speech.length).toBeGreaterThan(0);
    expect(speech.every((e: any) => e.startS >= 4)).toBe(true);
    // Sampled frames are point samples, not intervals.
    expect(review.evidence.filter((e: any) => e.track === 'visual').every((e: any) => e.endS === null && e.timing === 'sampled')).toBe(true);

    // A human correction…
    const corrected = await ok('PATCH', `/evidence/${speech[0].id}`, { text: 'Corrected by a human.' });
    expect(corrected.originalText).toBe(speech[0].text);
    state.correctedId = speech[0].id;

    // …survives the retry, which only does the missing chunk.
    const retry = await ok('POST', `/resources/${state.refA}/recognize`);
    const done = await settle(retry.job.id);
    expect(done.status).toBe('completed');
    expect((done.meta as any).usage.calls).toBe(1);
    review = await ok('GET', `/resources/${state.refA}/review`);
    expect(review.coverage.speech.state).toBe('complete');
    expect(review.evidence.find((e: any) => e.id === state.correctedId).text).toBe('Corrected by a human.');
    expect(review.evidence.some((e: any) => e.track === 'speech' && e.startS < 4)).toBe(true);
  });

  it('a failing source does not block a healthy peer', async () => {
    const { mockControls } = await import('../server/ai/mock.ts');
    const [b] = await upload(state.p1, [refB]);
    state.refB = b.id;
    mockControls.failTranscriptions = 5;
    mockControls.failSkills = 5;
    const failed = await settle((await ok('POST', `/resources/${b.id}/recognize`)).job.id);
    mockControls.failTranscriptions = 0;
    mockControls.failSkills = 0;
    expect(failed.status).toBe('failed');
    const peer = await ok('GET', `/resources/${state.refA}/review`);
    expect(peer.coverage.speech.state).toBe('complete');
    const again = await settle((await ok('POST', `/resources/${b.id}/recognize`)).job.id);
    expect(again.status).toBe('completed');
  });

  it('reports a file without audio as having no audio track, not as silent speech', async () => {
    const [silent] = await upload(state.p1, [clip2]);
    const review = await ok('GET', `/resources/${silent.id}/review`);
    expect(review.coverage.speech.state).toBe('no_audio_track');
    await ok('POST', '/trash/move', { type: 'resource', id: silent.id });
    await ok('POST', '/trash/purge', { type: 'resource', id: silent.id });
  });
});

describe('analysis with source-linked insights (M7, scenarios 1, 5, 6)', () => {
  it('analyses references without a Brief and links every insight to a real moment', async () => {
    const project = await ok('POST', '/projects', { name: 'No brief' });
    state.p4 = project.id;
    const [r] = await upload(project.id, [refA]);
    state.p4ref = r.id;
    await settle((await ok('POST', `/resources/${r.id}/recognize`)).job.id);
    await ok('PATCH', `/resources/${r.id}`, { selected: true });
    const started = await ok('POST', `/projects/${project.id}/analyses`, {});
    expect((await settle(started.job.id)).status).toBe('completed');
    const { current } = await ok('GET', `/projects/${project.id}/analyses`);
    expect(current.result.insights.length).toBeGreaterThanOrEqual(1);
    expect(current.result.insights.length).toBeLessThanOrEqual(5);
    expect(current.result.references[0].beats.length).toBeGreaterThan(1);
    for (const insight of current.result.insights) {
      expect(insight.citations.length).toBeGreaterThan(0);
      for (const c of insight.citations) {
        expect(c.resourceId).toBe(r.id);
        expect(c.supported).toBe(true);
        expect(c.startS).toBeGreaterThanOrEqual(0);
        expect(c.startS).toBeLessThanOrEqual(10);
      }
    }
    state.analysisId = current.id;
  });

  it('keeps citations working after the source is renamed and moved', async () => {
    const lib = await ok('GET', `/projects/${state.p4}/library`);
    const references = lib.folders.find((f: any) => f.systemKey === 'references');
    await ok('PATCH', `/resources/${state.p4ref}`, { name: 'hero reference.mp4', folderId: references.id });
    const { current, sources } = await ok('GET', `/projects/${state.p4}/analyses`);
    expect(current.id).toBe(state.analysisId);
    expect(sources[current.result.insights[0].citations[0].resourceId].name).toBe('hero reference.mp4');
    const review = await ok('GET', `/resources/${state.p4ref}/review`);
    expect(review.evidence.length).toBeGreaterThan(0);
  });

  it('a failed run leaves the previous analysis current', async () => {
    const { mockControls } = await import('../server/ai/mock.ts');
    mockControls.failSkills = 1;
    const started = await ok('POST', `/projects/${state.p4}/analyses`, {});
    expect((await settle(started.job.id)).status).toBe('failed');
    const { current, history } = await ok('GET', `/projects/${state.p4}/analyses`);
    expect(current.id).toBe(state.analysisId);
    expect(history[0].status).toBe('failed');
  });

  it('refuses to analyse before any recognition exists, with a recovery hint', async () => {
    const project = await ok('POST', '/projects', { name: 'Unrecognised' });
    const [r] = await upload(project.id, [refB]);
    const res = await api('POST', `/projects/${project.id}/analyses`, { resourceIds: [r.id] });
    expect(res.status).toBe(409);
    expect((res.data as any).recovery).toMatch(/recognition/);
  });
});

describe('planning, storyboard and CSV (M8, M9, scenarios 1 and 8)', () => {
  it('takes a standalone video to an approved direction without a Series or a Brief', async () => {
    const plan = await ok('POST', `/projects/${state.p4}/videos`, { title: 'Launch film', topic: 'One clear demonstration' });
    const video = plan.created[0];
    state.video = video.id;
    expect(video.seriesId).toBeNull();
    const job = await settle((await ok('POST', `/videos/${video.id}/directions/generate`, { instruction: '' })).job.id);
    expect(job.status).toBe('completed');
    let v = await ok('GET', `/videos/${video.id}`);
    expect(v.directions).toHaveLength(2);
    expect(v.directions[0].content.title).not.toBe(v.directions[1].content.title);
    // Generic exploration is labelled as such.
    expect(v.directions[0].content.assumptions.join(' ')).toMatch(/generic/i);
    expect(v.video.approvedDirectionId).toBeNull(); // viewing is not approving
    v = await ok('POST', `/directions/${v.directions[0].id}/approve`);
    expect(v.video.approvedDirectionId).toBe(v.directions[0].id);
    state.direction = v.directions[0].id;
    // Editing makes a new, unapproved version; the approval stays on the version it was given to.
    v = await ok('PATCH', `/directions/${state.direction}`, { ...v.directions[0].content, premise: 'Edited premise' });
    const edited = v.directions.find((d: any) => d.version === 2);
    expect(edited.approvedAt).toBeNull();
    expect(v.video.approvedDirectionId).toBe(state.direction);
  });

  it('generates a storyboard, keeps edited rows on regeneration, and exports the saved version as CSV', async () => {
    let job = await settle((await ok('POST', `/videos/${state.video}/storyboard/generate`, { targetDurationS: 20, aspect: '9:16' })).job.id);
    expect(job.status).toBe('completed');
    let v = await ok('GET', `/videos/${state.video}`);
    const sb = v.video.storyboard;
    expect(sb.mode).toBe('generic');
    expect(sb.brief.assumptions.join(' ')).toMatch(/Generic/);
    expect(sb.shots[0].startS).toBe(0);
    expect(sb.shots.at(-1).endS).toBeCloseTo(20, 0);
    for (let i = 1; i < sb.shots.length; i++) expect(sb.shots[i].startS).toBeCloseTo(sb.shots[i - 1].endS, 5);

    const shots = sb.shots.map((s: any, i: number) => (i === 1 ? { ...s, dialogue: '我们只改这一句, with "quotes"', edited: true } : s));
    v = await ok('PUT', `/videos/${state.video}/storyboard`, { shots, base: sb.updatedAt });
    expect(v.video.storyboardDirty).toBe(true);
    // A stale tab cannot overwrite the newer copy.
    expect((await api('PUT', `/videos/${state.video}/storyboard`, { shots: sb.shots, base: sb.updatedAt })).status).toBe(409);

    job = await settle((await ok('POST', `/videos/${state.video}/storyboard/generate`, { targetDurationS: 20, aspect: '9:16', keepEdited: true })).job.id);
    v = await ok('GET', `/videos/${state.video}`);
    expect(v.video.storyboard.shots[1].dialogue).toBe('我们只改这一句, with "quotes"');
    // The unsaved working copy was preserved as a version before regeneration.
    expect(v.versions.some((x: any) => x.label === 'Auto-saved before regeneration')).toBe(true);

    v = await ok('POST', `/videos/${state.video}/storyboard/versions`, { label: 'For the shoot' });
    expect(v.video.storyboardDirty).toBe(false);
    state.version = v.versions[0].id;
    state.versionShots = v.versions[0].storyboard.shots;
  });

  it('survives a restart and exports a CSV that matches the saved version', async () => {
    await restartServer();
    const v = await ok('GET', `/videos/${state.video}`);
    expect(v.video.storyboard.shots[1].dialogue).toBe('我们只改这一句, with "quotes"');
    const csv = (await download(`/storyboard-versions/${state.version}/csv`)).toString('utf8');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('Shot,Start (s),End (s),Timecode,Framing / Camera,Visual / Action,Dialogue / VO,On-screen Text,Music / SFX,Production Notes');
    expect(lines).toHaveLength(state.versionShots.length + 1);
    expect(lines[2]).toContain('"我们只改这一句, with ""quotes"""');
    expect(lines[1].startsWith('S01,0,')).toBe(true);
    // Later edits to the working copy do not change what the saved version exports.
    const again = (await download(`/storyboard-versions/${state.version}/csv`)).toString('utf8');
    expect(again).toBe(csv);
  });

  it('manages a Series separately and explains what happens to its videos on delete', async () => {
    let plan = await ok('POST', `/projects/${state.p4}/series`, { name: 'How-to set', premise: 'One tip per episode' });
    const series = plan.series[0];
    const topics = await settle((await ok('POST', `/projects/${state.p4}/topics/suggest`, { count: 3, seriesId: series.id })).job.id);
    const preview = (topics.meta as any).topics;
    expect(preview).toHaveLength(3);
    plan = await ok('GET', `/projects/${state.p4}/plan`);
    expect(plan.videos).toHaveLength(1); // preview only — nothing was added
    plan = await ok('POST', `/projects/${state.p4}/videos`, { items: preview.slice(0, 2), seriesId: series.id });
    expect(plan.videos.filter((v: any) => v.seriesId === series.id)).toHaveLength(2);
    const impact = await ok('GET', `/trash/impact?type=series&id=${series.id}`);
    expect(impact.lines[0]).toMatch(/2 videos/);
    const moved = await ok('POST', '/trash/move', { type: 'series', id: series.id, seriesVideos: 'keep' });
    expect(moved.note).toMatch(/standalone/);
    plan = await ok('GET', `/projects/${state.p4}/plan`);
    expect(plan.videos).toHaveLength(3);
    expect(plan.videos.every((v: any) => v.seriesId === null)).toBe(true);
    // Trash → restore → permanent removal of a planned video.
    const extra = plan.videos.at(-1);
    await ok('POST', '/trash/move', { type: 'video', id: extra.id });
    expect((await ok('GET', `/projects/${state.p4}/trash`)).videos).toHaveLength(1);
    await ok('POST', '/trash/restore', { type: 'video', id: extra.id });
    await ok('POST', '/trash/move', { type: 'video', id: extra.id });
    await ok('POST', '/trash/purge', { type: 'video', id: extra.id });
    expect((await api('GET', `/videos/${extra.id}`)).status).toBe(404);
  });

  it('flags plans for review when adopted context changes, without discarding them', async () => {
    await ok('PUT', `/projects/${state.p4}/brief/product`, { value: 'Reusable bottle' });
    const v = await ok('GET', `/videos/${state.video}`);
    expect(v.review.storyboardStale).toBe(true);
    expect(v.video.storyboard.shots.length).toBeGreaterThan(0);
  });
});

describe('optional AI production (M10, scenarios 9 and 13)', () => {
  it('assembles a draft from the user’s own assets without any generation, then revises pacing', async () => {
    const lib = await ok('GET', `/projects/${state.p4}/library`);
    const production = lib.folders.find((f: any) => f.systemKey === 'production');
    const added = await upload(state.p4, [clip1, clip2], production.id);
    expect(added.every((a: any) => a.productionUse)).toBe(true);
    let prod = await ok('GET', `/videos/${state.video}/production`);
    expect(prod.assets.map((a: any) => a.name).sort()).toEqual(['S01 kitchen wide.mp4', 'broll hands.mp4']);
    // The reference is never eligible footage by default.
    expect(prod.assets.some((a: any) => a.id === state.p4ref)).toBe(false);

    const started = await ok('POST', `/videos/${state.video}/drafts`, { storyboardVersionId: state.version });
    expect((await settle(started.job.id)).status).toBe('completed');
    prod = await ok('GET', `/videos/${state.video}/production`);
    expect(prod.generations).toHaveLength(0);
    const draft = prod.drafts[0];
    expect(draft.status).toBe('completed');
    expect(draft.edl.clips[0].assetId).toBe(added[0].id); // "S01 …" matched by name
    expect(draft.edl.clips.filter((c: any) => c.assetId === null).length).toBeGreaterThan(0);
    expect(draft.notes.join(' ')).toMatch(/no eligible asset/);
    expect(draft.notes.join(' ')).toMatch(/Narration is not generated/);
    const file = path.join(dataDir, 'draft1.mp4');
    fs.writeFileSync(file, await download(`/resources/${draft.resourceId}/file?download=1`));
    const firstDuration = probeDuration(file);
    expect(firstDuration).toBeGreaterThan(10);
    state.draft = draft.id;

    const revised = await ok('POST', `/drafts/${draft.id}/revise`, { instruction: 'Make the pacing faster' });
    expect((await settle(revised.job.id)).status).toBe('completed');
    prod = await ok('GET', `/videos/${state.video}/production`);
    expect(prod.drafts).toHaveLength(2);
    expect(prod.drafts[0].parentId).toBe(draft.id);
    fs.writeFileSync(file, await download(`/resources/${prod.drafts[0].resourceId}/file?download=1`));
    expect(probeDuration(file)).toBeLessThan(firstDuration - 1);
    expect(prod.generations).toHaveLength(0); // revising reused assets; nothing was generated
  });

  it('generates a labelled demo clip for one shot and ties it to the saved plan', async () => {
    const started = await ok('POST', `/videos/${state.video}/generations`, { storyboardVersionId: state.version, shotId: 'S02', prompt: 'Hands open the bottle, close-up' });
    expect((await settle(started.job.id)).status).toBe('completed');
    const prod = await ok('GET', `/videos/${state.video}/production`);
    const gen = prod.generations[0];
    expect(gen.provider).toBe('demo');
    const asset = prod.assets.find((a: any) => a.id === gen.resourceId);
    expect(asset.origin).toBe('generated');
    expect(asset.source.shotId).toBe('S02');
    expect(asset.source.storyboardVersionId).toBe(state.version);
  });

  it('a failed render keeps the storyboard, the assets and the CSV export', async () => {
    const before = await ok('GET', `/videos/${state.video}`);
    const res = await api('POST', `/videos/${state.video}/drafts`, { storyboardVersionId: 'sbv_missing000000000' });
    expect(res.status).toBe(404);
    const after = await ok('GET', `/videos/${state.video}`);
    expect(after.video.storyboard).toEqual(before.video.storyboard);
    expect((await download(`/storyboard-versions/${state.version}/csv`)).length).toBeGreaterThan(100);
    // Deleting a draft removes only the draft and its file.
    const prod = await ok('DELETE', `/drafts/${state.draft}`);
    expect(prod.drafts.some((d: any) => d.id === state.draft)).toBe(false);
    expect(prod.assets.length).toBeGreaterThanOrEqual(2);
    expect((await ok('GET', `/videos/${state.video}`)).versions.length).toBe(after.versions.length);
  });
});

describe('discovery and URL acquisition (M3, scenarios 11 and 12)', () => {
  it('without a metrics source returns labelled search links and claims no popularity', async () => {
    const started = await ok('POST', `/projects/${state.p4}/discovery`, { instruction: 'reusable bottle demo' });
    expect((await settle(started.job.id)).status).toBe('completed');
    const { runs } = await ok('GET', `/projects/${state.p4}/discovery`);
    expect(runs[0].candidates.every((c: any) => c.kind === 'link' && c.scores.popularity === null)).toBe(true);
    expect(new Set(runs[0].candidates.map((c: any) => c.platform))).toEqual(new Set(['youtube', 'tiktok', 'instagram']));
    expect(runs[0].basis.method).toMatch(/nothing here is ranked as popular/);
  });

  it('with YouTube data ranks by relevance and popularity separately and names missing metrics', async () => {
    const { setDiscoveryFetch } = await import('../server/discovery.ts');
    process.env.YOUTUBE_API_KEY = 'test-key';
    const day = 864e5;
    const videos = [
      { id: 'aaa', snippet: { title: 'Bottle demo', channelTitle: 'One', publishedAt: new Date(Date.now() - 10 * day).toISOString() }, statistics: { viewCount: '1000', likeCount: '100', commentCount: '10' } },
      { id: 'bbb', snippet: { title: 'Bottle review', channelTitle: 'Two', publishedAt: new Date(Date.now() - 10 * day).toISOString() }, statistics: { viewCount: '900000', commentCount: '50' } },
      { id: 'ccc', snippet: { title: 'Unrelated viral clip', channelTitle: 'Three', publishedAt: new Date(Date.now() - 2 * day).toISOString() }, statistics: { viewCount: '90000000', likeCount: '5000000', commentCount: '9000' } },
    ];
    setDiscoveryFetch((async (input: URL | string) => {
      const url = new URL(String(input));
      const body = url.pathname.endsWith('/search') ? { items: videos.map((v) => ({ id: { videoId: v.id } })) } : url.searchParams.get('chart') ? { items: [] } : { items: videos };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch);
    const started = await ok('POST', `/projects/${state.p4}/discovery`, { instruction: 'reusable bottle demo', region: 'us', days: 30 });
    expect((await settle(started.job.id)).status).toBe('completed');
    setDiscoveryFetch(null);
    delete process.env.YOUTUBE_API_KEY;
    const { runs } = await ok('GET', `/projects/${state.p4}/discovery`);
    const verified = runs[0].candidates.filter((c: any) => c.kind === 'verified');
    // The demo judge scores by position (0.9, 0.8, 0.7): all pass the relevance gate here.
    expect(verified.map((c: any) => c.title)).toContain('Bottle demo');
    const hidden = verified.find((c: any) => c.title === 'Bottle review');
    expect(hidden.metrics.likes).toBeNull();
    expect(hidden.reason).toMatch(/likes hidden/);
    expect(verified.every((c: any) => c.metrics.shares === null)).toBe(true);
    expect(runs[0].basis.scope).toMatch(/region US · uploaded in the last 30 days/);
    expect(runs[0].basis.limits.join(' ')).toMatch(/not comparable with other platforms/);
    expect(verified.every((c: any) => typeof c.scores.relevance === 'number' && typeof c.scores.popularity === 'number')).toBe(true);
  });

  it('explains unsupported links and a missing downloader instead of faking a download', async () => {
    const notUrl = await api('POST', `/projects/${state.p4}/acquire`, { url: 'not a link' });
    expect(notUrl.status).toBe(400);
    expect((await api('POST', `/projects/${state.p4}/acquire`, { url: 'file:///etc/passwd' })).status).toBe(400);
    const { tools } = await import('../server/media.ts');
    if (!tools().ytdlp) {
      // Any web video page is accepted, not only the three Discovery platforms.
      const res = await api('POST', `/projects/${state.p4}/acquire`, { url: 'https://vimeo.com/123456' });
      expect(res.status).toBe(424);
      expect((res.data as any).recovery).toMatch(/Install/);
    }
    // A link-only record is labelled as not acquired and cannot be analysed.
    const link = await ok('POST', `/projects/${state.p4}/links`, { url: 'https://www.tiktok.com/@someone/video/123' });
    expect(link.kind).toBe('link');
    expect(link.source.note).toBe('External link — not acquired');
    expect((await api('PATCH', `/resources/${link.id}`, { selected: true })).status).toBe(409);
    expect((await api('POST', `/resources/${link.id}/recognize`)).status).toBe(409);
  });
});

describe('portability (§10, scenario 10)', () => {
  it('exports and imports a project with sources, context, corrections and saved outputs', async () => {
    const archive = await download(`/projects/${state.p1}/export`);
    const file = path.join(dataDir, 'export.vaproject.tar');
    fs.writeFileSync(file, archive);
    // Credentials are never part of an archive.
    expect(archive.includes(Buffer.from('settings.json'))).toBe(false);
    const imported = await ok('POST', '/projects/import', fileForm([{ path: file, type: 'application/x-tar' }], {}, 'file'));
    expect(imported.name).toBe('Bottle launch 2');
    const copy = (await ok('GET', `/projects/${imported.projectId}`)).project;
    expect(copy.brief.fields.product.value).toBe('Insulated steel bottle');
    const lib = await ok('GET', `/projects/${imported.projectId}/library`);
    const ref = lib.resources.find((r: any) => r.name === 'reference-a.mp4');
    expect(ref.id).not.toBe(state.refA);
    const review = await ok('GET', `/resources/${ref.id}/review`);
    expect(review.evidence.some((e: any) => e.text === 'Corrected by a human.' && e.originalText)).toBe(true);
    expect((await download(`/resources/${ref.id}/file`)).length).toBe(fs.statSync(refA).size);
    // The original is untouched by changes to the import.
    await ok('PUT', `/projects/${imported.projectId}/brief/product`, { value: 'Changed in the copy' });
    expect((await ok('GET', `/projects/${state.p1}`)).project.brief.fields.product.value).toBe('Insulated steel bottle');
  });

  it('clearing cache keeps originals and recognition results', async () => {
    const cleared = await ok('POST', `/projects/${state.p1}/cache/clear`);
    expect(cleared.freedBytes).toBeGreaterThan(0);
    const review = await ok('GET', `/resources/${state.refA}/review`);
    expect(review.evidence.length).toBeGreaterThan(0);
    expect((await download(`/resources/${state.refA}/file`)).length).toBeGreaterThan(1000);
  });

  it('rejects a file that is not a project archive', async () => {
    const bogus = path.join(dataDir, 'bogus.tar');
    fs.writeFileSync(bogus, 'not a tar');
    const res = await api('POST', '/projects/import', fileForm([{ path: bogus, type: 'application/x-tar' }], {}, 'file'));
    expect(res.status).toBe(400);
  });
});

describe('restart recovery (§8)', () => {
  it('marks unfinished work as interrupted and never replays it on startup', async () => {
    const { q, newId, now } = await import('../server/db.ts');
    q.insert('jobs', { id: newId('job'), projectId: state.p1, type: 'recognition', targetId: state.refA, label: 'Recognising', status: 'processing', progress: 0.4, message: '', error: null, meta: {}, createdAt: now(), updatedAt: now() });
    await restartServer();
    const { interrupted } = await ok('GET', `/projects/${state.p1}`);
    expect(interrupted).toHaveLength(1);
    expect(interrupted[0].status).toBe('interrupted');
    const jobs = await ok('GET', `/projects/${state.p1}/jobs`);
    expect(jobs.filter((j: any) => j.status === 'processing')).toHaveLength(0);
  });
});
