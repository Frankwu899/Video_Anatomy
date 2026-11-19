import fs from 'node:fs';
import path from 'node:path';
import type { Analysis, Draft, Evidence, Folder, Resource, Series, SourceInfo, TrashImpact, Video } from '../shared/types.ts';
import { cacheDir, mediaDir, paths } from './config.ts';
import { HttpError, must, newId, now, PROJECT_TABLES, q, touchProject } from './db.ts';
import { stopJob, stopJobsFor } from './jobs.ts';
import { browserPlayable, clearResourceCache, kindOf, probe } from './media.ts';

/** Predictable file, folder and Trash behaviour. No model reasoning (PRD §11.1). */

export const STARTER_FOLDERS: { key: NonNullable<Folder['systemKey']>; name: string }[] = [
  { key: 'inbox', name: 'Inbox' },
  { key: 'references', name: 'References' },
  { key: 'documents', name: 'Documents' },
  { key: 'production', name: 'Production Assets' },
];

export function createStarterFolders(projectId: string) {
  for (const f of STARTER_FOLDERS)
    q.insert('folders', { id: newId('fld'), projectId, parentId: null, name: f.name, systemKey: f.key, createdAt: now(), trashedAt: null, trashBatch: null });
}

export function systemFolder(projectId: string, key: NonNullable<Folder['systemKey']>): Folder {
  return must(q.get<Folder>('SELECT * FROM folders WHERE project_id = ? AND system_key = ?', projectId, key), 'Folder');
}

export function isInside(folderId: string | null, ancestorId: string): boolean {
  let current = folderId;
  for (let depth = 0; current && depth < 50; depth++) {
    if (current === ancestorId) return true;
    current = q.byId<Folder>('folders', current)?.parentId ?? null;
  }
  return false;
}

/** Sibling names stay unique so restore and move never silently shadow another item. */
export function uniqueName(kind: 'folder' | 'resource', projectId: string, parentId: string | null, name: string, excludeId = '', suffix = ''): string {
  const table = kind === 'folder' ? 'folders' : 'resources';
  const column = kind === 'folder' ? 'parent_id' : 'folder_id';
  const taken = new Set(
    q
      .all<{ id: string; name: string }>(`SELECT id, name FROM ${table} WHERE project_id = ? AND ${column} IS ? AND trashed_at IS NULL`, projectId, parentId)
      .filter((r) => r.id !== excludeId)
      .map((r) => r.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  const ext = kind === 'resource' ? path.extname(name) : '';
  const stem = ext ? name.slice(0, -ext.length) : name;
  if (suffix && !taken.has(`${stem} (${suffix})${ext}`.toLowerCase())) return `${stem} (${suffix})${ext}`;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem} (${suffix ? `${suffix} ${n}` : n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} ${Date.now()}${ext}`;
}

export async function extractText(file: string, ext: string): Promise<{ status: Resource['textStatus']; text: string; note?: string }> {
  try {
    if (['txt', 'md', 'csv'].includes(ext)) {
      const text = fs.readFileSync(file, 'utf8');
      return { status: text.trim() ? 'read' : 'empty', text };
    }
    if (ext === 'docx') {
      const mammoth = await import('mammoth');
      const { value } = await mammoth.default.extractRawText({ path: file });
      return { status: value.trim() ? 'read' : 'empty', text: value };
    }
    if (ext === 'pdf') {
      const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(file)));
      const { text } = await pdfText(pdf, { mergePages: true });
      const out = Array.isArray(text) ? text.join('\n') : text;
      return out.trim()
        ? { status: 'read', text: out }
        : { status: 'empty', text: '', note: 'No text layer found — this PDF may be scanned images. Paste the text instead.' };
    }
    if (ext === 'xlsx') {
      const mod = (await import('read-excel-file/node')) as unknown as { default: (f: string) => Promise<{ sheet: string; data: unknown[][] }[]> };
      const sheets = await mod.default(file);
      const text = sheets
        .map((s) => `# ${s.sheet}\n${s.data.map((row) => row.map((c) => (c == null ? '' : String(c))).join('\t')).join('\n')}`)
        .join('\n\n');
      return { status: text.trim() ? 'read' : 'empty', text };
    }
  } catch {
    return { status: 'stored', text: '', note: 'Stored, but its contents could not be read. Paste the relevant text instead.' };
  }
  return { status: 'stored', text: '', note: `Stored, but .${ext || 'this'} files are not read. Paste the relevant text, or use .docx, .pdf, .xlsx, .txt.` };
}

export async function addResourceFromFile(opts: {
  projectId: string;
  folderId: string | null;
  tmpPath: string;
  name: string;
  mime?: string;
  origin: Resource['origin'];
  source?: SourceInfo;
  selected?: boolean;
  productionUse?: boolean;
  readText?: boolean;
}): Promise<Resource & { textNote?: string }> {
  const id = newId('res');
  const ext = path.extname(opts.name).slice(1).toLowerCase();
  const dir = mediaDir(opts.projectId);
  fs.mkdirSync(dir, { recursive: true });
  const file = ext ? `${id}.${ext}` : id;
  const dest = path.join(dir, file);
  try {
    fs.renameSync(opts.tmpPath, dest);
  } catch {
    fs.copyFileSync(opts.tmpPath, dest);
    fs.rmSync(opts.tmpPath, { force: true });
  }
  const kind = kindOf(opts.name, opts.mime);
  const info = kind === 'video' || kind === 'audio' || kind === 'image' ? await probe(dest) : null;
  const folderId = opts.folderId ?? systemFolder(opts.projectId, 'inbox').id;
  const production = systemFolder(opts.projectId, 'production');
  let textStatus: Resource['textStatus'] = 'none';
  let textContent: string | null = null;
  let textNote: string | undefined;
  if (kind === 'document' && opts.readText !== false) {
    const out = await extractText(dest, ext);
    textStatus = out.status;
    textContent = out.text.slice(0, 400_000) || null;
    textNote = out.note;
  }
  const resource: Resource = {
    id,
    projectId: opts.projectId,
    folderId,
    name: uniqueName('resource', opts.projectId, folderId, opts.name),
    kind,
    mime: opts.mime ?? '',
    ext,
    size: fs.statSync(dest).size,
    duration: kind === 'image' ? null : (info?.duration ?? null),
    width: info?.width ?? null,
    height: info?.height ?? null,
    file,
    origin: opts.origin,
    source: opts.source ?? {},
    selected: opts.selected ?? false,
    productionUse: opts.productionUse ?? isInside(folderId, production.id),
    textStatus,
    media: info ? { hasAudio: info.hasAudio, hasVideo: info.hasVideo, vcodec: info.vcodec, acodec: info.acodec } : {},
    createdAt: now(),
    trashedAt: null,
    trashBatch: null,
  };
  resource.media.playable = browserPlayable(resource);
  q.insert('resources', { ...resource, textContent });
  touchProject(opts.projectId);
  return { ...resource, textNote };
}

export const resourceCols = 'id, project_id, folder_id, name, kind, mime, ext, size, duration, width, height, file, origin, source_json, selected, production_use, text_status, media_json, created_at, trashed_at, trash_batch';

export function getResource(id: string): Resource {
  return must(q.get<Resource>(`SELECT ${resourceCols} FROM resources WHERE id = ?`, id), 'File');
}

// ---------- Trash ----------

export type TrashType = 'project' | 'folder' | 'resource' | 'series' | 'video';

function descendants(folderId: string): string[] {
  const out: string[] = [];
  const stack = [folderId];
  while (stack.length) {
    const id = stack.pop()!;
    out.push(id);
    for (const child of q.all<Folder>('SELECT * FROM folders WHERE parent_id = ? AND trashed_at IS NULL', id)) stack.push(child.id);
  }
  return out;
}

export function trashItem(type: TrashType, id: string, opts: { seriesVideos?: 'keep' | 'trash' } = {}): { note?: string } {
  const t = now();
  const batch = newId('bat');
  if (type === 'project') {
    must(q.byId('projects', id), 'Project');
    for (const job of q.all<{ id: string }>(`SELECT id FROM jobs WHERE project_id = ? AND status = 'processing'`, id)) stopJob(job.id);
    q.run('UPDATE projects SET trashed_at = ? WHERE id = ?', t, id);
    return {};
  }
  if (type === 'resource') {
    const r = getResource(id);
    stopJobsFor(id);
    q.run('UPDATE resources SET trashed_at = ?, trash_batch = ?, selected = 0 WHERE id = ?', t, batch, id);
    touchProject(r.projectId);
    return {};
  }
  if (type === 'folder') {
    const folder = must(q.byId<Folder>('folders', id), 'Folder');
    if (folder.systemKey) throw new HttpError(409, `“${folder.name}” is a starting folder and stays in place.`, 'You can rename it, or delete the items inside it.');
    const ids = descendants(id);
    q.tx(() => {
      for (const fid of ids) {
        q.run('UPDATE folders SET trashed_at = ?, trash_batch = ? WHERE id = ?', t, batch, fid);
        q.run('UPDATE resources SET trashed_at = ?, trash_batch = ?, selected = 0 WHERE folder_id = ? AND trashed_at IS NULL', t, batch, fid);
      }
    });
    touchProject(folder.projectId);
    return {};
  }
  if (type === 'series') {
    const series = must(q.byId<Series>('series', id), 'Series');
    q.tx(() => {
      q.run('UPDATE series SET trashed_at = ?, trash_batch = ? WHERE id = ?', t, batch, id);
      if (opts.seriesVideos === 'trash') q.run('UPDATE videos SET trashed_at = ?, trash_batch = ? WHERE series_id = ? AND trashed_at IS NULL', t, batch, id);
      else q.run('UPDATE videos SET series_id = NULL WHERE series_id = ? AND trashed_at IS NULL', id);
    });
    touchProject(series.projectId);
    return { note: opts.seriesVideos === 'trash' ? 'The series and its videos are in Trash.' : 'The series is in Trash. Its videos are now standalone.' };
  }
  const video = must(q.byId<Video>('videos', id), 'Video');
  q.run('UPDATE videos SET trashed_at = ?, trash_batch = ? WHERE id = ?', t, batch, id);
  touchProject(video.projectId);
  return {};
}

export function restoreItem(type: TrashType, id: string): { note?: string } {
  const notes: string[] = [];
  if (type === 'project') {
    const p = must(q.byId<{ id: string; name: string }>('projects', id), 'Project');
    const clash = q.get('SELECT id FROM projects WHERE name = ? AND trashed_at IS NULL AND id != ?', p.name, id);
    if (clash) {
      q.run('UPDATE projects SET name = ? WHERE id = ?', `${p.name} (restored)`, id);
      notes.push(`Another project is named “${p.name}”, so this one was restored as “${p.name} (restored)”.`);
    }
    q.run('UPDATE projects SET trashed_at = NULL WHERE id = ?', id);
  } else if (type === 'resource') {
    const r = getResource(id);
    let folderId = r.folderId;
    const folder = folderId ? q.byId<Folder>('folders', folderId) : undefined;
    if (!folder || folder.trashedAt) {
      folderId = systemFolder(r.projectId, 'inbox').id;
      notes.push('Its folder is no longer available, so it was restored to Inbox.');
    }
    const name = uniqueName('resource', r.projectId, folderId, r.name, r.id, 'restored');
    if (name !== r.name) notes.push(`A file with that name already exists there, so it was restored as “${name}”.`);
    q.run('UPDATE resources SET trashed_at = NULL, trash_batch = NULL, folder_id = ?, name = ? WHERE id = ?', folderId, name, id);
    touchProject(r.projectId);
  } else if (type === 'folder') {
    const folder = must(q.byId<Folder>('folders', id), 'Folder');
    let parentId = folder.parentId;
    const parent = parentId ? q.byId<Folder>('folders', parentId) : undefined;
    if (parentId && (!parent || parent.trashedAt)) {
      parentId = null;
      notes.push('Its parent folder is no longer available, so it was restored at the top level.');
    }
    const name = uniqueName('folder', folder.projectId, parentId, folder.name, folder.id, 'restored');
    if (name !== folder.name) notes.push(`A folder with that name already exists there, so it was restored as “${name}”.`);
    q.tx(() => {
      q.run('UPDATE folders SET trashed_at = NULL, trash_batch = NULL WHERE trash_batch = ?', folder.trashBatch);
      q.run('UPDATE resources SET trashed_at = NULL, trash_batch = NULL WHERE trash_batch = ?', folder.trashBatch);
      q.run('UPDATE folders SET parent_id = ?, name = ? WHERE id = ?', parentId, name, id);
    });
    touchProject(folder.projectId);
  } else if (type === 'series') {
    const s = must(q.byId<Series & { trashBatch: string }>('series', id), 'Series');
    q.run('UPDATE series SET trashed_at = NULL, trash_batch = NULL WHERE id = ?', id);
    const restored = q.run('UPDATE videos SET trashed_at = NULL, trash_batch = NULL WHERE trash_batch = ?', s.trashBatch).changes;
    if (restored) notes.push(`${restored} video${restored === 1 ? '' : 's'} deleted with the series ${restored === 1 ? 'was' : 'were'} restored too.`);
    else notes.push('Videos that were made standalone when the series was deleted stay standalone.');
    touchProject(s.projectId);
  } else {
    const v = must(q.byId<Video>('videos', id), 'Video');
    const series = v.seriesId ? q.byId<Series>('series', v.seriesId) : undefined;
    if (v.seriesId && (!series || series.trashedAt)) {
      q.run('UPDATE videos SET series_id = NULL WHERE id = ?', id);
      notes.push('Its series is no longer available, so it was restored as a standalone video.');
    }
    q.run('UPDATE videos SET trashed_at = NULL, trash_batch = NULL WHERE id = ?', id);
    touchProject(v.projectId);
  }
  return { note: notes.join(' ') || undefined };
}

function purgeResource(r: Resource) {
  stopJobsFor(r.id);
  if (r.file) fs.rmSync(path.join(mediaDir(r.projectId), r.file), { force: true });
  clearResourceCache(r.projectId, r.id);
  q.run('DELETE FROM evidence WHERE resource_id = ?', r.id);
  q.run('DELETE FROM rec_tasks WHERE resource_id = ?', r.id);
  q.run('UPDATE generations SET resource_id = NULL WHERE resource_id = ?', r.id);
  q.run('UPDATE drafts SET resource_id = NULL WHERE resource_id = ?', r.id);
  q.run('UPDATE candidates SET resource_id = NULL, status = ? WHERE resource_id = ?', 'candidate', r.id);
  q.run('DELETE FROM resources WHERE id = ?', r.id);
}

function purgeVideo(id: string) {
  for (const table of ['directions', 'storyboard_versions', 'exports', 'generations', 'drafts']) q.run(`DELETE FROM ${table} WHERE video_id = ?`, id);
  q.run('DELETE FROM videos WHERE id = ?', id);
}

export function purgeItem(type: TrashType, id: string) {
  if (type === 'project') {
    const p = must(q.byId<{ id: string; trashedAt: string | null }>('projects', id), 'Project');
    if (!p.trashedAt) throw new HttpError(409, 'Move the project to Trash before deleting it permanently.');
    q.tx(() => {
      for (const table of PROJECT_TABLES) q.run(`DELETE FROM ${table} WHERE project_id = ?`, id);
      q.run('DELETE FROM jobs WHERE project_id = ?', id);
      q.run('DELETE FROM projects WHERE id = ?', id);
    });
    fs.rmSync(path.join(paths.projects, id), { recursive: true, force: true });
    fs.rmSync(cacheDir(id), { recursive: true, force: true });
    return;
  }
  if (type === 'resource') return q.tx(() => purgeResource(getResource(id)));
  if (type === 'folder') {
    const folder = must(q.byId<Folder>('folders', id), 'Folder');
    return q.tx(() => {
      for (const r of q.all<Resource>(`SELECT ${resourceCols} FROM resources WHERE trash_batch = ?`, folder.trashBatch)) purgeResource(r);
      q.run('DELETE FROM folders WHERE trash_batch = ?', folder.trashBatch);
    });
  }
  if (type === 'series') {
    const s = must(q.byId<Series & { trashBatch: string }>('series', id), 'Series');
    return q.tx(() => {
      for (const v of q.all<Video>('SELECT * FROM videos WHERE trash_batch = ?', s.trashBatch)) purgeVideo(v.id);
      q.run('DELETE FROM series WHERE id = ?', id);
    });
  }
  must(q.byId('videos', id), 'Video');
  q.tx(() => purgeVideo(id));
}

/** Plain-language consequences, shown before delete and before permanent removal. */
export function impactOf(type: TrashType, id: string): TrashImpact {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (type === 'resource') {
    const r = getResource(id);
    const evidence = q.all<Evidence>('SELECT * FROM evidence WHERE resource_id = ?', id);
    const corrected = evidence.filter((e) => e.editedAt).length;
    const analyses = q.all<Analysis>('SELECT * FROM analyses WHERE project_id = ?', r.projectId).filter((a) => a.resourceIds.includes(id)).length;
    const drafts = q.all<Draft>('SELECT * FROM drafts WHERE project_id = ?', r.projectId).filter((d) => d.resourceId === id || d.edl?.clips.some((c) => c.assetId === id)).length;
    const lines = ['Moves to Trash. You can restore it with its recognition results intact.'];
    if (r.selected) lines.push('It is removed from the set selected for analysis.');
    const permanentLines = [r.file ? 'The original file is erased from this computer.' : 'The link record is erased.'];
    if (evidence.length) permanentLines.push(`${plural(evidence.length, 'recognition item')}${corrected ? ` (including ${plural(corrected, 'correction')} you made)` : ''} are erased. Re-recognising would cost again.`);
    if (analyses) permanentLines.push(`${plural(analyses, 'saved analysis')} cite${analyses === 1 ? 's' : ''} it. The analysis text stays, but its examples can no longer open the source.`);
    if (drafts) permanentLines.push(`${plural(drafts, 'draft edit')} use${drafts === 1 ? 's' : ''} it and can no longer be re-rendered.`);
    return { title: `Delete “${r.name}”?`, lines, permanentLines };
  }
  if (type === 'folder') {
    const folder = must(q.byId<Folder>('folders', id), 'Folder');
    const ids = folder.trashedAt ? null : descendants(id);
    const files = ids
      ? ids.reduce((n, fid) => n + q.all('SELECT id FROM resources WHERE folder_id = ? AND trashed_at IS NULL', fid).length, 0)
      : q.all('SELECT id FROM resources WHERE trash_batch = ?', folder.trashBatch).length;
    const sub = ids ? ids.length - 1 : q.all('SELECT id FROM folders WHERE trash_batch = ?', folder.trashBatch).length - 1;
    return {
      title: `Delete folder “${folder.name}”?`,
      lines: [`The folder and everything in it — ${plural(files, 'file')}${sub ? `, ${plural(sub, 'subfolder')}` : ''} — move to Trash together and restore together.`],
      permanentLines: [`${plural(files, 'file')} and their recognition results are erased from this computer. Saved analyses keep their text but lose the ability to open these sources.`],
    };
  }
  if (type === 'series') {
    const s = must(q.byId<Series & { trashBatch: string | null }>('series', id), 'Series');
    const count = s.trashedAt
      ? q.all('SELECT id FROM videos WHERE trash_batch = ?', s.trashBatch).length
      : q.all('SELECT id FROM videos WHERE series_id = ? AND trashed_at IS NULL', id).length;
    return {
      title: `Delete series “${s.name}”?`,
      lines: s.trashedAt
        ? [`In Trash with ${plural(count, 'video')}.`]
        : [`This series groups ${plural(count, 'video')}. Choose whether they become standalone videos or go to Trash with the series.`],
      permanentLines: [count ? `The series and the ${plural(count, 'video')} deleted with it are erased, including their directions and storyboards.` : 'The series is erased. Videos that became standalone are not affected.'],
    };
  }
  if (type === 'video') {
    const v = must(q.byId<Video>('videos', id), 'Video');
    const dirs = q.all('SELECT id FROM directions WHERE video_id = ?', id).length;
    const versions = q.all('SELECT id FROM storyboard_versions WHERE video_id = ?', id).length;
    const drafts = q.all('SELECT id FROM drafts WHERE video_id = ?', id).length;
    return {
      title: `Delete planned video “${v.title}”?`,
      lines: ['Moves to Trash with its directions and storyboard. Restore brings all of it back.'],
      permanentLines: [
        `${plural(dirs, 'direction')}, ${plural(versions, 'saved storyboard version')}${v.storyboard ? ' and the working storyboard' : ''} are erased.`,
        drafts ? `${plural(drafts, 'draft edit record')} are erased. Generated clips and rendered draft files stay in the library.` : 'Generated clips and rendered files, if any, stay in the library.',
      ],
    };
  }
  const p = must(q.byId<{ name: string }>('projects', id), 'Project');
  const files = q.all('SELECT id FROM resources WHERE project_id = ?', id).length;
  return {
    title: `Delete project “${p.name}”?`,
    lines: ['Moves to Trash. Nothing is erased; restore brings the whole project back.'],
    permanentLines: [`Everything in the project is erased from this computer: ${plural(files, 'file')}, the Brief, conversation, analyses, plans and drafts. Projects created from its context are not affected.`],
  };
}
