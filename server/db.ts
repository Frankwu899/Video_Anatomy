import { DatabaseSync } from 'node:sqlite';
import { customAlphabet } from 'nanoid';
import { ensureDirs, paths } from './config.ts';

/**
 * One SQLite file holds every durable record. Rows use snake_case columns;
 * application objects use camelCase. Columns ending in `_json` hold JSON.
 */

const nano = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 16);
export const ID_PREFIXES = ['prj', 'msg', 'prp', 'fld', 'res', 'tsk', 'evd', 'anl', 'ser', 'vid', 'dir', 'lin', 'sbv', 'exp', 'gen', 'drf', 'job', 'run', 'cnd', 'bat', 'acq', 'van', 'bpt'] as const;
export type IdPrefix = (typeof ID_PREFIXES)[number];
export const newId = (prefix: IdPrefix) => `${prefix}_${nano()}`;
/** Matches any app id; used to remap ids on import/duplicate. */
export const ID_PATTERN = new RegExp(`\\b(?:${ID_PREFIXES.join('|')})_[0-9a-z]{16}\\b`, 'g');
export const now = () => new Date().toISOString();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', brief_json TEXT NOT NULL DEFAULT '{"fields":{}}', origin_json TEXT NOT NULL DEFAULT '{"kind":"blank"}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, trashed_at TEXT);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', attachments_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, reply_to TEXT, meta_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS proposals (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, message_id TEXT, field TEXT NOT NULL, value TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', rationale TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, name TEXT NOT NULL, system_key TEXT, created_at TEXT NOT NULL, trashed_at TEXT, trash_batch TEXT);
CREATE TABLE IF NOT EXISTS resources (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, folder_id TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL DEFAULT '', ext TEXT NOT NULL DEFAULT '', size INTEGER, duration REAL, width INTEGER, height INTEGER, file TEXT, origin TEXT NOT NULL, source_json TEXT NOT NULL DEFAULT '{}', selected INTEGER NOT NULL DEFAULT 0, production_use INTEGER NOT NULL DEFAULT 0, text_status TEXT NOT NULL DEFAULT 'none', text_content TEXT, media_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, trashed_at TEXT, trash_batch TEXT);
CREATE TABLE IF NOT EXISTS rec_tasks (id TEXT PRIMARY KEY, resource_id TEXT NOT NULL, project_id TEXT NOT NULL, track TEXT NOT NULL, idx INTEGER NOT NULL, start_s REAL NOT NULL, end_s REAL NOT NULL, status TEXT NOT NULL, error TEXT, meta_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence (id TEXT PRIMARY KEY, resource_id TEXT NOT NULL, project_id TEXT NOT NULL, task_id TEXT, track TEXT NOT NULL, start_s REAL NOT NULL, end_s REAL, text TEXT NOT NULL, original_text TEXT, timing TEXT NOT NULL, edited_at TEXT);
CREATE TABLE IF NOT EXISTS analyses (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, resource_ids_json TEXT NOT NULL, instruction TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, error TEXT, result_json TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS series (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, premise TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, trashed_at TEXT, trash_batch TEXT);
CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, series_id TEXT, title TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '', approved_direction_id TEXT, storyboard_json TEXT, storyboard_dirty INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, trashed_at TEXT, trash_batch TEXT);
CREATE TABLE IF NOT EXISTS directions (id TEXT PRIMARY KEY, video_id TEXT NOT NULL, project_id TEXT NOT NULL, lineage_id TEXT NOT NULL, version INTEGER NOT NULL, origin TEXT NOT NULL, content_json TEXT NOT NULL, approved_at TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS storyboard_versions (id TEXT PRIMARY KEY, video_id TEXT NOT NULL, project_id TEXT NOT NULL, direction_id TEXT, version INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '', storyboard_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS exports (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, video_id TEXT NOT NULL, storyboard_version_id TEXT NOT NULL, kind TEXT NOT NULL, filename TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS generations (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, video_id TEXT NOT NULL, storyboard_version_id TEXT NOT NULL, shot_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, prompt TEXT NOT NULL, params_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, provider_request_id TEXT, error TEXT, resource_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, video_id TEXT NOT NULL, storyboard_version_id TEXT NOT NULL, version INTEGER NOT NULL, instruction TEXT NOT NULL DEFAULT '', edl_json TEXT, notes_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, error TEXT, resource_id TEXT, parent_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, project_id TEXT, type TEXT NOT NULL, target_id TEXT, label TEXT NOT NULL, status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, message TEXT NOT NULL DEFAULT '', error TEXT, meta_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS discovery_runs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, instruction TEXT NOT NULL, basis_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS candidates (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, project_id TEXT NOT NULL, platform TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', creator TEXT NOT NULL DEFAULT '', thumb TEXT NOT NULL DEFAULT '', metrics_json TEXT NOT NULL DEFAULT '{}', retrieved_at TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', scores_json TEXT NOT NULL DEFAULT '{}', kind TEXT NOT NULL DEFAULT 'link', status TEXT NOT NULL DEFAULT 'candidate', resource_id TEXT);
CREATE TABLE IF NOT EXISTS acquisitions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, batch_id TEXT NOT NULL, url TEXT NOT NULL, platform TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, error TEXT, note TEXT, title TEXT NOT NULL DEFAULT '', resource_id TEXT, candidate_id TEXT, use_login INTEGER NOT NULL DEFAULT 0, browser TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS video_analyses (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, resource_id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, error TEXT, result_json TEXT, evidence_fingerprint TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS blueprints (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, resource_ids_json TEXT NOT NULL, instruction TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, error TEXT, result_json TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_resources_project ON resources(project_id);
CREATE INDEX IF NOT EXISTS idx_acq_batch ON acquisitions(batch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_van_resource ON video_analyses(resource_id, created_at);
CREATE INDEX IF NOT EXISTS idx_evidence_resource ON evidence(resource_id, start_s);
CREATE INDEX IF NOT EXISTS idx_tasks_resource ON rec_tasks(resource_id);
CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id, created_at);
`;

/** Every table that carries project data, with the column that scopes it. Order matters for import. */
export const PROJECT_TABLES = [
  'messages', 'proposals', 'folders', 'resources', 'rec_tasks', 'evidence', 'analyses', 'series', 'videos',
  'directions', 'storyboard_versions', 'exports', 'generations', 'drafts', 'discovery_runs', 'candidates',
  'acquisitions', 'video_analyses', 'blueprints',
] as const;

/** Columns added after v0.1. Existing databases get them on open; nothing is dropped. */
const MIGRATIONS: [table: string, column: string, definition: string][] = [
  ['videos', 'blueprint_id', 'TEXT'],
  ['candidates', 'format', 'TEXT'],
  ['candidates', 'meta_json', "TEXT NOT NULL DEFAULT '{}'"],
];

const BOOL_COLUMNS = new Set(['selected', 'production_use', 'archived', 'storyboard_dirty', 'use_login']);

let db: DatabaseSync | null = null;

export function openDb(file = paths.db) {
  ensureDirs();
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 4000;');
  db.exec(SCHEMA);
  for (const [table, column, definition] of MIGRATIONS) {
    const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  columnCache.clear();
  return db;
}

export function closeDb() {
  db?.close();
  db = null;
}

function handle() {
  if (!db) openDb();
  return db!;
}

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

type Row = Record<string, unknown>;

export function fromRow<T>(row: Row | undefined): T | undefined {
  if (!row) return undefined;
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.endsWith('_json')) out[camel(key.slice(0, -5))] = value == null ? null : JSON.parse(String(value));
    else if (BOOL_COLUMNS.has(key)) out[camel(key)] = Boolean(value);
    else out[camel(key)] = value;
  }
  return out as T;
}

const columnCache = new Map<string, Set<string>>();
function columns(table: string) {
  let cols = columnCache.get(table);
  if (!cols) {
    cols = new Set((handle().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
    columnCache.set(table, cols);
  }
  return cols;
}

function toRow(table: string, obj: Row): Row {
  const cols = columns(table);
  const out: Row = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    const base = snake(key);
    if (cols.has(`${base}_json`)) out[`${base}_json`] = value == null ? null : JSON.stringify(value);
    else if (cols.has(base)) out[base] = typeof value === 'boolean' ? Number(value) : value;
  }
  return out;
}

type Param = string | number | bigint | null | Uint8Array;

export const q = {
  all<T>(sql: string, ...params: Param[]): T[] {
    return (handle().prepare(sql).all(...params) as Row[]).map((r) => fromRow<T>(r)!);
  },
  get<T>(sql: string, ...params: Param[]): T | undefined {
    return fromRow<T>(handle().prepare(sql).get(...params) as Row | undefined);
  },
  run(sql: string, ...params: Param[]) {
    return handle().prepare(sql).run(...params);
  },
  raw(sql: string, ...params: Param[]): Row[] {
    return handle().prepare(sql).all(...params) as Row[];
  },
  insert<T extends object>(table: string, obj: T): T {
    const row = toRow(table, obj as Row);
    const keys = Object.keys(row);
    handle()
      .prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...(Object.values(row) as Param[]));
    return obj;
  },
  insertRaw(table: string, row: Row) {
    const cols = columns(table);
    const keys = Object.keys(row).filter((k) => cols.has(k));
    handle()
      .prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...(keys.map((k) => row[k]) as Param[]));
  },
  update(table: string, id: string, patch: object) {
    const row = toRow(table, patch as Row);
    const keys = Object.keys(row);
    if (!keys.length) return;
    handle()
      .prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...(Object.values(row) as Param[]), id);
  },
  byId<T>(table: string, id: string): T | undefined {
    return fromRow<T>(handle().prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Row | undefined);
  },
  tx<T>(fn: () => T): T {
    const h = handle();
    h.exec('BEGIN');
    try {
      const result = fn();
      h.exec('COMMIT');
      return result;
    } catch (err) {
      h.exec('ROLLBACK');
      throw err;
    }
  },
};

export class HttpError extends Error {
  status: number;
  recovery?: string;
  constructor(status: number, message: string, recovery?: string) {
    super(message);
    this.status = status;
    this.recovery = recovery;
  }
}

export function must<T>(value: T | undefined | null, what = 'Item'): T {
  if (value == null) throw new HttpError(404, `${what} not found. It may have been permanently deleted.`);
  return value;
}

export function touchProject(projectId: string) {
  q.run('UPDATE projects SET updated_at = ? WHERE id = ?', now(), projectId);
}
