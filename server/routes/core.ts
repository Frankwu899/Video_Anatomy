import fs from 'node:fs';
import path from 'node:path';
import type { Router } from 'express';
import multer from 'multer';
import type { Attachment, Evidence, Folder, Job, Message, Project, Proposal, Resource, Series, SystemStatus, Video } from '../../shared/types.ts';
import { testOpenAI } from '../ai/llm.ts';
import { creds, DATA_DIR, limits, models, paths, providerName, readSettings, VERSION, writeSettings } from '../config.ts';
import { questionsAsked, QUESTION_BUDGET, projectOf, runIntakeTurn, setBriefField, stopIntake } from '../creative.ts';
import { HttpError, must, newId, now, q, touchProject } from '../db.ts';
import { stopJob } from '../jobs.ts';
import {
  addResourceFromFile, createStarterFolders, getResource, impactOf, isInside, purgeItem, resourceCols, restoreItem, systemFolder, trashItem, uniqueName, type TrashType,
} from '../library.ts';
import { clearProjectCache, playbackProxy, resourcePath, thumbnail, tools } from '../media.ts';
import { createFromContext, duplicateProject, exportProject, importProject, uniqueProjectName } from '../portability.ts';
import { coverage, estimate, evidenceOf, startRecognition } from '../recognition.ts';
import { analysisState, startVideoAnalysis } from '../insights.ts';
import { resourceFormat } from '../../shared/types.ts';
import { higgsfieldConfig } from '../production.ts';

export const upload = multer({ dest: paths.tmp, limits: { fileSize: limits.maxUploadMb * 1024 * 1024 } });

/** multer decodes file names as latin1; restore UTF-8 so Chinese names survive. */
const fileName = (f: Express.Multer.File) => Buffer.from(f.originalname, 'latin1').toString('utf8');

const TRASH_TYPES: TrashType[] = ['project', 'folder', 'resource', 'series', 'video'];
const trashType = (v: unknown): TrashType => {
  if (!TRASH_TYPES.includes(v as TrashType)) throw new HttpError(400, 'Unknown item type.');
  return v as TrashType;
};

export function systemStatus(): SystemStatus {
  const t = tools();
  return {
    version: VERSION,
    provider: providerName(),
    keys: { openai: Boolean(creds.openai()), higgsfield: higgsfieldConfig().ready, youtube: Boolean(creds.youtube()) },
    models: models(),
    demoMode: providerName() === 'mock',
    tools: { ffmpeg: t.ffmpeg, ffprobe: t.ffprobe, ytdlp: t.ytdlp, drawtext: t.drawtext && Boolean(t.font) },
    dataDir: DATA_DIR,
    limits: { maxUploadMb: limits.maxUploadMb, audioChunkS: limits.audioChunkS, maxFrames: limits.maxFrames },
  };
}

export function coreRoutes(r: Router) {
  // ---------- System ----------
  r.get('/system/status', (_req, res) => res.json(systemStatus()));

  r.put('/system/settings', (req, res) => {
    const b = req.body as Record<string, unknown>;
    const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : undefined);
    const patch: Parameters<typeof writeSettings>[0] = {};
    // Empty string clears a key; an absent field leaves it untouched.
    for (const k of ['openaiApiKey', 'higgsfieldKeyId', 'higgsfieldKeySecret', 'youtubeApiKey'] as const) if (str(k) !== undefined) patch[k] = str(k);
    if (typeof b.demoMode === 'boolean') patch.demoMode = b.demoMode;
    if (b.models && typeof b.models === 'object') patch.models = b.models as Record<string, string>;
    if (b.higgsfield && typeof b.higgsfield === 'object') patch.higgsfield = b.higgsfield as Record<string, string>;
    writeSettings(patch);
    tools(true);
    res.json({ status: systemStatus(), higgsfield: { ...higgsfieldConfig() }, envManaged: { openai: Boolean(process.env.OPENAI_API_KEY), higgsfield: Boolean(process.env.HF_API_KEY), youtube: Boolean(process.env.YOUTUBE_API_KEY) } });
  });

  r.get('/system/settings', (_req, res) => {
    const s = readSettings();
    res.json({ models: models(), higgsfield: higgsfieldConfig(), demoMode: Boolean(s.demoMode), envManaged: { openai: Boolean(process.env.OPENAI_API_KEY), higgsfield: Boolean(process.env.HF_API_KEY), youtube: Boolean(process.env.YOUTUBE_API_KEY), provider: process.env.VA_PROVIDER ?? null } });
  });

  r.post('/system/test-openai', async (_req, res) => res.json(await testOpenAI()));

  // ---------- Projects ----------
  r.get('/projects', (req, res) => {
    const trashed = req.query.trashed === '1';
    const rows = q.all<Project>(`SELECT * FROM projects WHERE trashed_at IS ${trashed ? 'NOT NULL' : 'NULL'} ORDER BY updated_at DESC`);
    const search = String(req.query.q ?? '').trim().toLowerCase();
    res.json(
      rows
        .filter((p) => !search || p.name.toLowerCase().includes(search) || Object.values(p.brief.fields).some((f) => f.value.toLowerCase().includes(search)))
        .map((p) => ({
          ...p,
          counts: {
            files: q.get<{ n: number }>('SELECT COUNT(*) n FROM resources WHERE project_id = ? AND trashed_at IS NULL', p.id)!.n,
            videos: q.get<{ n: number }>('SELECT COUNT(*) n FROM videos WHERE project_id = ? AND trashed_at IS NULL', p.id)!.n,
          },
        })),
    );
  });

  r.post('/projects', (req, res) => {
    const { name, sourceProjectId, contextKeys } = req.body as { name?: string; sourceProjectId?: string; contextKeys?: string[] };
    const clean = (name ?? '').trim() || 'Untitled project';
    let id: string;
    if (sourceProjectId) id = createFromContext(sourceProjectId, clean, contextKeys);
    else {
      id = newId('prj');
      q.insert('projects', { id, name: uniqueProjectName(clean), note: '', brief: { fields: {} }, origin: { kind: 'blank' }, createdAt: now(), updatedAt: now(), trashedAt: null });
      createStarterFolders(id);
    }
    res.status(201).json(projectOf(id));
  });

  r.post('/projects/import', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a project archive to import.');
    res.status(201).json(await importProject(req.file.path));
  });

  r.get('/projects/:id', (req, res) => {
    const project = projectOf(req.params.id);
    const interrupted = q.all<Job>(`SELECT * FROM jobs WHERE project_id = ? AND status = 'interrupted' ORDER BY created_at DESC LIMIT 10`, project.id);
    res.json({ project, interrupted });
  });

  r.patch('/projects/:id', (req, res) => {
    const project = projectOf(req.params.id);
    const { name, note } = req.body as { name?: string; note?: string };
    if (name !== undefined && !name.trim()) throw new HttpError(400, 'A project needs a name.');
    q.update('projects', project.id, { name: name?.trim(), note, updatedAt: now() });
    res.json(projectOf(project.id));
  });

  r.post('/projects/:id/duplicate', (req, res) => res.status(201).json(projectOf(duplicateProject(req.params.id))));

  r.get('/projects/:id/export', async (req, res) => {
    const { file, filename } = await exportProject(req.params.id);
    res.download(file, filename, { dotfiles: 'allow' }, () => fs.rm(file, { force: true }, () => undefined));
  });

  r.post('/projects/:id/cache/clear', (req, res) => {
    projectOf(req.params.id);
    res.json({ freedBytes: clearProjectCache(req.params.id) });
  });

  // ---------- Trash (all types) ----------
  r.get('/trash/impact', (req, res) => res.json(impactOf(trashType(req.query.type), String(req.query.id))));

  r.post('/trash/move', (req, res) => {
    const { type, id, seriesVideos } = req.body as { type: string; id: string; seriesVideos?: 'keep' | 'trash' };
    res.json(trashItem(trashType(type), id, { seriesVideos }));
  });

  r.post('/trash/restore', (req, res) => {
    const { type, id } = req.body as { type: string; id: string };
    res.json(restoreItem(trashType(type), id));
  });

  // Permanent deletion is always an explicit, separate request.
  r.post('/trash/purge', (req, res) => {
    const { type, id } = req.body as { type: string; id: string };
    purgeItem(trashType(type), id);
    res.json({ ok: true });
  });

  r.get('/projects/:id/trash', (req, res) => {
    const id = req.params.id;
    const batches = q.all<Folder>('SELECT * FROM folders WHERE project_id = ? AND trashed_at IS NOT NULL', id);
    const batchIds = new Set(batches.map((f) => f.trashBatch));
    // Show the top of each deleted folder tree; its contents travel with it.
    const folders = batches.filter((f) => !batches.some((p) => p.id === f.parentId && p.trashBatch === f.trashBatch));
    const resources = q.all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ? AND trashed_at IS NOT NULL ORDER BY trashed_at DESC`, id).filter((x) => !batchIds.has(x.trashBatch));
    const series = q.all<Series & { trashBatch: string }>('SELECT * FROM series WHERE project_id = ? AND trashed_at IS NOT NULL', id);
    const seriesBatches = new Set(series.map((s) => s.trashBatch));
    const videos = q.all<Video & { trashBatch: string }>('SELECT * FROM videos WHERE project_id = ? AND trashed_at IS NOT NULL', id).filter((v) => !seriesBatches.has(v.trashBatch));
    res.json({ folders, resources, series, videos });
  });

  r.post('/projects/:id/trash/empty', (req, res) => {
    const id = req.params.id;
    projectOf(id);
    for (const f of q.all<Folder>('SELECT * FROM folders WHERE project_id = ? AND trashed_at IS NOT NULL', id)) if (q.byId('folders', f.id)) purgeItem('folder', f.id);
    for (const x of q.all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ? AND trashed_at IS NOT NULL`, id)) purgeItem('resource', x.id);
    for (const s of q.all<Series>('SELECT * FROM series WHERE project_id = ? AND trashed_at IS NOT NULL', id)) purgeItem('series', s.id);
    for (const v of q.all<Video>('SELECT * FROM videos WHERE project_id = ? AND trashed_at IS NOT NULL', id)) if (q.byId('videos', v.id)) purgeItem('video', v.id);
    res.json({ ok: true });
  });

  // ---------- Intake & Brief ----------
  const intakeState = (projectId: string) => {
    const project = projectOf(projectId);
    const asked = questionsAsked(projectId);
    return {
      brief: project.brief,
      messages: q.all<Message>('SELECT * FROM messages WHERE project_id = ? ORDER BY created_at, role DESC', projectId),
      proposals: q.all<Proposal>('SELECT * FROM proposals WHERE project_id = ? ORDER BY created_at', projectId),
      budget: { default: QUESTION_BUDGET, asked, remaining: Math.max(0, QUESTION_BUDGET - asked) },
      attachmentsFolder: systemFolder(projectId, 'documents').name,
    };
  };

  r.get('/projects/:id/intake', (req, res) => res.json(intakeState(req.params.id)));

  r.post('/projects/:id/intake/messages', upload.array('files', 8), async (req, res) => {
    const project = projectOf(String(req.params.id));
    const text = String((req.body as { text?: string }).text ?? '').trim();
    const deeper = (req.body as { deeper?: string }).deeper === '1';
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!text && !files.length) throw new HttpError(400, 'Write a message or attach a file.');
    const attachments: Attachment[] = [];
    // Attachments are kept in Documents — a disclosed destination, visible in the Library.
    for (const f of files) {
      const added = await addResourceFromFile({ projectId: project.id, folderId: systemFolder(project.id, 'documents').id, tmpPath: f.path, name: fileName(f), mime: f.mimetype, origin: 'upload' });
      attachments.push({ resourceId: added.id, name: added.name, textStatus: added.textStatus === 'read' ? 'read' : added.textStatus === 'empty' ? 'empty' : 'stored', note: added.textNote });
    }
    const t = now();
    const user: Message = { id: newId('msg'), projectId: project.id, role: 'user', content: text, attachments, status: 'complete', replyTo: null, meta: {}, createdAt: t };
    const assistant: Message = { id: newId('msg'), projectId: project.id, role: 'assistant', content: '', attachments: [], status: 'pending', replyTo: user.id, meta: {}, createdAt: t };
    // The user's turn is saved before any model call, so it survives Stop, failure and restart.
    q.insert('messages', user);
    q.insert('messages', assistant);
    try {
      runIntakeTurn(assistant.id, { deeper });
    } catch (err) {
      q.update('messages', assistant.id, { status: 'failed', meta: { error: (err as Error).message } });
    }
    res.status(201).json(intakeState(project.id));
  });

  r.post('/messages/:id/stop', (req, res) => {
    stopIntake(req.params.id);
    res.json({ ok: true });
  });

  // Retry reuses the saved user turn — the message is not duplicated.
  r.post('/messages/:id/retry', (req, res) => {
    const message = must(q.byId<Message>('messages', req.params.id), 'Message');
    if (message.role !== 'assistant' || message.status === 'pending' || message.status === 'complete') throw new HttpError(409, 'There is nothing to retry for this message.');
    runIntakeTurn(message.id, { deeper: Boolean((req.body as { deeper?: boolean }).deeper) });
    res.json(intakeState(message.projectId));
  });

  r.post('/proposals/:id/adopt', (req, res) => {
    const p = must(q.byId<Proposal>('proposals', req.params.id), 'Suggestion');
    const value = typeof (req.body as { value?: string }).value === 'string' ? (req.body as { value: string }).value : p.value;
    const source = p.kind === 'recommendation' ? 'Assistant suggestion, adopted by you' : p.source;
    setBriefField(projectOf(p.projectId), p.field, value, value === p.value ? source : `${source} (edited)`);
    q.run('DELETE FROM proposals WHERE id = ?', p.id);
    res.json(intakeState(p.projectId));
  });

  // Dismissed suggestions are removed, not archived (PRD M2).
  r.delete('/proposals/:id', (req, res) => {
    const p = must(q.byId<Proposal>('proposals', req.params.id), 'Suggestion');
    q.run('DELETE FROM proposals WHERE id = ?', p.id);
    res.json(intakeState(p.projectId));
  });

  r.put('/projects/:id/brief/:field', (req, res) => {
    const project = projectOf(req.params.id);
    setBriefField(project, req.params.field, String((req.body as { value?: string }).value ?? ''), 'Entered by you');
    res.json(intakeState(project.id));
  });

  // Mark copied context as reviewed.
  r.post('/projects/:id/brief/review', (req, res) => {
    const project = projectOf(req.params.id);
    const fields = Object.fromEntries(Object.entries(project.brief.fields).map(([k, v]) => [k, { ...v, copiedFrom: undefined, source: v.copiedFrom ? `Copied from “${v.copiedFrom}”, reviewed by you` : v.source }]));
    q.update('projects', project.id, { brief: { ...project.brief, fields } });
    res.json(intakeState(project.id));
  });

  // ---------- Library ----------
  const libraryState = (projectId: string) => ({
    folders: q.all<Folder>('SELECT * FROM folders WHERE project_id = ? AND trashed_at IS NULL ORDER BY name COLLATE NOCASE', projectId),
    resources: q.all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ? AND trashed_at IS NULL ORDER BY created_at DESC`, projectId).map((x) => ({ ...x, coverage: x.kind === 'video' || x.kind === 'audio' ? coverage(x) : null })),
    trashCount:
      q.get<{ n: number }>('SELECT COUNT(*) n FROM resources WHERE project_id = ? AND trashed_at IS NOT NULL', projectId)!.n +
      q.get<{ n: number }>('SELECT COUNT(*) n FROM videos WHERE project_id = ? AND trashed_at IS NOT NULL', projectId)!.n +
      q.get<{ n: number }>('SELECT COUNT(*) n FROM series WHERE project_id = ? AND trashed_at IS NOT NULL', projectId)!.n +
      q.get<{ n: number }>(`SELECT COUNT(*) n FROM folders WHERE project_id = ? AND trashed_at IS NOT NULL`, projectId)!.n,
  });

  r.get('/projects/:id/library', (req, res) => {
    projectOf(req.params.id);
    res.json(libraryState(req.params.id));
  });

  r.post('/projects/:id/folders', (req, res) => {
    const project = projectOf(req.params.id);
    const { name, parentId } = req.body as { name?: string; parentId?: string | null };
    const clean = (name ?? '').trim();
    if (!clean) throw new HttpError(400, 'A folder needs a name.');
    if (parentId) must(q.byId<Folder>('folders', parentId), 'Parent folder');
    if (uniqueName('folder', project.id, parentId ?? null, clean) !== clean) throw new HttpError(409, `A folder named “${clean}” already exists here.`);
    q.insert('folders', { id: newId('fld'), projectId: project.id, parentId: parentId ?? null, name: clean, systemKey: null, createdAt: now(), trashedAt: null, trashBatch: null });
    res.status(201).json(libraryState(project.id));
  });

  r.patch('/folders/:id', (req, res) => {
    const folder = must(q.byId<Folder>('folders', req.params.id), 'Folder');
    const { name, parentId } = req.body as { name?: string; parentId?: string | null };
    const nextParent = parentId === undefined ? folder.parentId : parentId;
    const nextName = name === undefined ? folder.name : name.trim();
    if (!nextName) throw new HttpError(400, 'A folder needs a name.');
    if (parentId !== undefined && parentId !== folder.parentId) {
      if (folder.systemKey) throw new HttpError(409, 'Starting folders stay at the top level.');
      if (parentId && isInside(parentId, folder.id)) throw new HttpError(409, 'A folder cannot be moved into itself.');
    }
    if (uniqueName('folder', folder.projectId, nextParent, nextName, folder.id) !== nextName) throw new HttpError(409, `A folder named “${nextName}” already exists there.`);
    // Only the label and position change — ids, analysis links and source history are untouched.
    q.update('folders', folder.id, { name: nextName, parentId: nextParent });
    res.json(libraryState(folder.projectId));
  });

  r.post('/projects/:id/resources', upload.array('files', 40), async (req, res) => {
    const project = projectOf(String(req.params.id));
    const folderId = (req.body as { folderId?: string }).folderId || null;
    if (folderId) must(q.byId<Folder>('folders', folderId), 'Folder');
    const added: Resource[] = [];
    for (const f of (req.files as Express.Multer.File[] | undefined) ?? [])
      added.push(await addResourceFromFile({ projectId: project.id, folderId, tmpPath: f.path, name: fileName(f), mime: f.mimetype, origin: 'upload' }));
    res.status(201).json({ added, ...libraryState(project.id) });
  });

  r.patch('/resources/:id', (req, res) => {
    const x = getResource(req.params.id);
    const { name, folderId, selected, productionUse } = req.body as { name?: string; folderId?: string; selected?: boolean; productionUse?: boolean };
    const patch: Record<string, unknown> = {};
    const nextFolder = folderId ?? x.folderId;
    if (folderId) must(q.byId<Folder>('folders', folderId), 'Folder');
    if (name !== undefined || folderId) {
      const clean = (name ?? x.name).trim();
      if (!clean) throw new HttpError(400, 'A file needs a name.');
      patch.name = uniqueName('resource', x.projectId, nextFolder, clean, x.id);
      patch.folderId = nextFolder;
    }
    if (selected !== undefined) {
      if (selected && (x.origin === 'draft' || x.origin === 'generated')) throw new HttpError(409, 'Generated clips and assembled drafts are outputs, not source evidence, so they cannot be analysed as references.');
      if (selected && x.kind !== 'video' && x.kind !== 'audio') throw new HttpError(409, 'Only video and audio files can be selected for analysis.', x.kind === 'link' ? 'Acquire this link first.' : undefined);
      patch.selected = selected;
    }
    if (productionUse !== undefined) patch.productionUse = productionUse;
    q.update('resources', x.id, patch);
    touchProject(x.projectId);
    res.json(libraryState(x.projectId));
  });

  r.post('/projects/:id/resources/bulk', (req, res) => {
    const project = projectOf(req.params.id);
    const { ids, action, folderId } = req.body as { ids: string[]; action: 'move' | 'trash' | 'select' | 'deselect'; folderId?: string };
    for (const id of ids ?? []) {
      const x = getResource(id);
      if (x.projectId !== project.id) continue;
      if (action === 'trash') trashItem('resource', id);
      else if (action === 'move' && folderId) q.update('resources', id, { folderId, name: uniqueName('resource', project.id, folderId, x.name, id) });
      else if (action === 'select' && (x.kind === 'video' || x.kind === 'audio') && x.origin !== 'draft' && x.origin !== 'generated') q.update('resources', id, { selected: true });
      else if (action === 'deselect') q.update('resources', id, { selected: false });
    }
    res.json(libraryState(project.id));
  });

  r.get('/resources/:id/file', async (req, res) => {
    const x = getResource(req.params.id);
    let file = resourcePath(x);
    if (!fs.existsSync(file)) throw new HttpError(404, 'The stored file is missing from the project folder.', 'Restore it from a backup, or delete this entry.');
    // Playback only: unsupported formats play through a rebuildable derivative. Recognition always reads the original.
    if (req.query.original !== '1' && x.kind === 'video' && x.media.playable === false) file = await playbackProxy(x);
    if (req.query.download === '1') return res.download(file, x.name, { dotfiles: 'allow' });
    res.sendFile(file, { dotfiles: 'allow', headers: { 'Content-Type': x.kind === 'video' && file.endsWith('.mp4') ? 'video/mp4' : x.mime || 'application/octet-stream' } });
  });

  r.get('/resources/:id/thumb', async (req, res) => {
    const x = getResource(req.params.id);
    if (!x.file || (x.kind !== 'video' && x.kind !== 'image')) return res.status(204).end();
    try {
      res.sendFile(await thumbnail(x), { dotfiles: 'allow', maxAge: 3600_000 });
    } catch {
      res.status(204).end();
    }
  });

  r.get('/resources/:id/text', (req, res) => {
    const row = must(q.get<{ textContent: string | null; textStatus: string; name: string }>('SELECT text_content, text_status, name FROM resources WHERE id = ?', req.params.id), 'File');
    res.json({ name: row.name, status: row.textStatus, text: (row.textContent ?? '').slice(0, 60_000) });
  });

  // ---------- Recognition & evidence ----------
  const reviewState = (id: string) => {
    const x = getResource(id);
    return { resource: x, coverage: coverage(x), evidence: evidenceOf(id), estimate: x.kind === 'video' || x.kind === 'audio' ? estimate(x) : null, analysis: analysisState(id), format: resourceFormat(x) };
  };

  // Review's file browser: references only (not generated clips or drafts), with status at a glance.
  r.get('/projects/:id/review-list', (req, res) => {
    projectOf(String(req.params.id));
    const rows = q
      .all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ? AND trashed_at IS NULL AND kind IN ('video','audio') AND origin NOT IN ('draft','generated') ORDER BY created_at DESC`, req.params.id)
      .map((x) => {
        const a = analysisState(x.id);
        return { ...x, coverage: coverage(x), format: resourceFormat(x), analysis: a.current ? (a.evidenceChanged ? 'stale' : 'current') : a.last?.status === 'processing' ? 'processing' : 'none' };
      });
    res.json(rows);
  });

  // Per-video analysis, on request only. recognizeFirst: recognise, then analyse.
  r.post('/resources/:id/analyse', (req, res) => res.status(202).json({ job: startVideoAnalysis(req.params.id, { recognizeFirst: Boolean((req.body as { recognizeFirst?: boolean }).recognizeFirst) }) }));

  r.get('/resources/:id/review', (req, res) => res.json(reviewState(req.params.id)));

  // Starts (or resumes) recognition. Finished parts are never repeated.
  r.post('/resources/:id/recognize', (req, res) => res.status(202).json({ job: startRecognition(req.params.id) }));

  r.patch('/evidence/:id', (req, res) => {
    const e = must(q.byId<Evidence>('evidence', req.params.id), 'Evidence');
    const text = String((req.body as { text?: string }).text ?? '').trim();
    if (!text) throw new HttpError(400, 'The corrected text cannot be empty.', 'To undo a correction, use Revert.');
    // The original recognition text is preserved the first time a correction is made.
    q.update('evidence', e.id, { text, originalText: e.originalText ?? e.text, editedAt: now() });
    res.json(q.byId<Evidence>('evidence', e.id));
  });

  r.post('/evidence/:id/revert', (req, res) => {
    const e = must(q.byId<Evidence>('evidence', req.params.id), 'Evidence');
    if (e.originalText != null) q.update('evidence', e.id, { text: e.originalText, originalText: null, editedAt: null });
    res.json(q.byId<Evidence>('evidence', e.id));
  });

  // ---------- Jobs ----------
  r.get('/projects/:id/jobs', (req, res) => {
    res.json(q.all<Job>(`SELECT * FROM jobs WHERE project_id = ? AND (status = 'processing' OR updated_at > ?) ORDER BY created_at DESC LIMIT 30`, req.params.id, new Date(Date.now() - 15 * 60_000).toISOString()));
  });
  r.get('/jobs/:id', (req, res) => res.json(must(q.byId<Job>('jobs', req.params.id), 'Job')));
  r.post('/jobs/:id/stop', (req, res) => {
    stopJob(req.params.id);
    res.json({ ok: true });
  });
  r.post('/jobs/:id/dismiss', (req, res) => {
    q.run(`UPDATE jobs SET status = 'stopped' WHERE id = ? AND status = 'interrupted'`, req.params.id);
    res.json({ ok: true });
  });
}

export { path };
