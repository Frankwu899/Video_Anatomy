import fs from 'node:fs';
import path from 'node:path';
import * as tar from 'tar';
import type { Brief, Project } from '../shared/types.ts';
import { BRIEF_FIELDS } from '../shared/types.ts';
import { mediaDir, paths, VERSION } from './config.ts';
import { HttpError, ID_PATTERN, must, newId, now, PROJECT_TABLES, q, type IdPrefix } from './db.ts';
import { createStarterFolders } from './library.ts';

/**
 * Export / import / duplicate. A project archive is a plain tar with:
 *   manifest.json  — format + app version
 *   project.json   — every durable row of the project
 *   media/         — originals, generated clips, rendered drafts
 * It never contains credentials or rebuildable cache (PRD §10).
 */

export const ARCHIVE_FORMAT = 1;

interface Snapshot {
  project: Record<string, unknown>;
  tables: Record<string, Record<string, unknown>[]>;
}

export function snapshotProject(projectId: string): Snapshot {
  const project = must(q.raw('SELECT * FROM projects WHERE id = ?', projectId)[0], 'Project');
  const tables: Snapshot['tables'] = {};
  for (const table of PROJECT_TABLES) tables[table] = q.raw(`SELECT * FROM ${table} WHERE project_id = ?`, projectId);
  return { project, tables };
}

const IN_FLIGHT: Record<string, [string, string][]> = {
  messages: [['pending', 'interrupted']],
  rec_tasks: [['processing', 'interrupted'], ['queued', 'interrupted']],
  analyses: [['processing', 'interrupted']],
  generations: [['processing', 'interrupted'], ['queued', 'interrupted']],
  drafts: [['processing', 'interrupted']],
  discovery_runs: [['processing', 'interrupted']],
  candidates: [['acquiring', 'candidate']],
  acquisitions: [['queued', 'stopped'], ['downloading', 'stopped']],
  video_analyses: [['processing', 'interrupted']],
  blueprints: [['processing', 'interrupted']],
};

/** Insert a snapshot as a brand-new project. Every id is remapped so copies stay independent. */
export function restoreSnapshot(snapshot: Snapshot, opts: { name: string; origin: Project['origin']; mediaSrc: string }): string {
  const text = JSON.stringify(snapshot);
  const map = new Map<string, string>();
  const remapped = text.replace(ID_PATTERN, (id) => {
    let next = map.get(id);
    if (!next) {
      next = newId(id.slice(0, 3) as IdPrefix);
      map.set(id, next);
    }
    return next;
  });
  const copy = JSON.parse(remapped) as Snapshot;
  const oldProjectId = String(snapshot.project.id);
  const projectId = map.get(oldProjectId) ?? newId('prj');
  const t = now();

  const dest = mediaDir(projectId);
  fs.mkdirSync(dest, { recursive: true });
  const missing: string[] = [];
  for (const row of snapshot.tables.resources ?? []) {
    const file = row.file ? String(row.file) : null;
    if (!file) continue;
    const src = path.join(opts.mediaSrc, file);
    const target = path.join(dest, file.replace(ID_PATTERN, (id) => map.get(id) ?? id));
    if (fs.existsSync(src)) fs.copyFileSync(src, target);
    else missing.push(String(row.name));
  }

  q.tx(() => {
    q.insertRaw('projects', { ...copy.project, id: projectId, name: opts.name, origin_json: JSON.stringify(opts.origin), created_at: t, updated_at: t, trashed_at: null });
    for (const table of PROJECT_TABLES) {
      for (const row of copy.tables[table] ?? []) {
        for (const [from, to] of IN_FLIGHT[table] ?? []) if (row.status === from) row.status = to;
        q.insertRaw(table, { ...row, project_id: projectId });
      }
    }
  });
  if (missing.length) q.run('UPDATE projects SET note = ? WHERE id = ?', `Imported without ${missing.length} media file(s) that were missing from the archive: ${missing.slice(0, 5).join(', ')}`, projectId);
  return projectId;
}

export function duplicateProject(projectId: string): string {
  const source = must(q.byId<Project>('projects', projectId), 'Project');
  return restoreSnapshot(snapshotProject(projectId), {
    name: uniqueProjectName(`${source.name} copy`),
    origin: { kind: 'duplicate', fromName: source.name, at: now() },
    mediaSrc: mediaDir(projectId),
  });
}

export function uniqueProjectName(name: string): string {
  const taken = new Set(q.all<{ name: string }>('SELECT name FROM projects WHERE trashed_at IS NULL').map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; n < 500; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  return `${name} ${Date.now()}`;
}

/**
 * Context-only reuse: a new project that starts from another project's reusable
 * brand/product context — and nothing else. Assignment fields, conversation,
 * sources, approvals, jobs and outputs are deliberately left behind (PRD M1).
 */
export function createFromContext(sourceId: string, name: string, keys?: string[]): string {
  const source = must(q.byId<Project>('projects', sourceId), 'Project');
  const allowed = new Set(BRIEF_FIELDS.filter((f) => f.group === 'context').map((f) => f.key));
  const brief: Brief = { fields: {} };
  for (const [key, value] of Object.entries(source.brief.fields)) {
    if (!allowed.has(key) || (keys && !keys.includes(key))) continue;
    brief.fields[key] = { value: value.value, source: value.source, adoptedAt: now(), copiedFrom: source.name };
  }
  const id = newId('prj');
  q.insert('projects', { id, name: uniqueProjectName(name), note: '', brief, origin: { kind: 'context', fromName: source.name, at: now() }, createdAt: now(), updatedAt: now(), trashedAt: null });
  createStarterFolders(id);
  return id;
}

export async function exportProject(projectId: string): Promise<{ file: string; filename: string }> {
  const project = must(q.byId<Project>('projects', projectId), 'Project');
  const root = path.join(paths.projects, projectId);
  fs.mkdirSync(path.join(root, 'media'), { recursive: true });
  const snapshot = snapshotProject(projectId);
  const manifest = { format: ARCHIVE_FORMAT, app: 'video-anatomy', appVersion: VERSION, exportedAt: now(), projectName: project.name, files: (snapshot.tables.resources ?? []).filter((r) => r.file).length };
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify(snapshot));
  const safe = project.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-') || 'project';
  const file = path.join(paths.tmp, `${newId('exp')}.tar`);
  try {
    await tar.create({ file, cwd: root, portable: true }, ['manifest.json', 'project.json', 'media']);
  } finally {
    fs.rmSync(path.join(root, 'manifest.json'), { force: true });
    fs.rmSync(path.join(root, 'project.json'), { force: true });
  }
  return { file, filename: `${safe}.vaproject.tar` };
}

export async function importProject(archive: string): Promise<{ projectId: string; name: string }> {
  const dir = path.join(paths.tmp, `import-${newId('exp')}`);
  fs.mkdirSync(dir, { recursive: true });
  try {
    await tar.extract({
      file: archive,
      cwd: dir,
      // Only the three expected entries; never follow links or leave the folder.
      filter: (p, entry) => /^(manifest\.json|project\.json|media\/?|media\/[A-Za-z0-9_.-]+)$/.test(p.replace(/^\.\//, '')) && ['File', 'Directory'].includes((entry as { type?: string }).type ?? 'File'),
    });
    const manifestFile = path.join(dir, 'manifest.json');
    const projectFile = path.join(dir, 'project.json');
    if (!fs.existsSync(manifestFile) || !fs.existsSync(projectFile)) throw new HttpError(400, 'This file is not a Video Anatomy project archive.', 'Choose a .vaproject.tar file exported from this app.');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as { format: number; projectName: string };
    if (manifest.format > ARCHIVE_FORMAT) throw new HttpError(400, 'This archive was made by a newer version of the app.', 'Update the app, then import again.');
    const snapshot = JSON.parse(fs.readFileSync(projectFile, 'utf8')) as Snapshot;
    const name = uniqueProjectName(manifest.projectName || String(snapshot.project.name));
    const projectId = restoreSnapshot(snapshot, { name, origin: { kind: 'import', fromName: manifest.projectName, at: now() }, mediaSrc: path.join(dir, 'media') });
    return { projectId, name };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'The archive could not be read. It may be incomplete or damaged.', 'Export the project again and retry.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(archive, { force: true });
  }
}
