import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader so `npm start` works without extra tooling.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^["']|["']$/g, '');
    if (value && process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

export const DATA_DIR = path.resolve(process.env.VA_DATA_DIR ?? path.join(ROOT, 'data'));
export const PORT = Number(process.env.PORT ?? 4317);
export const VERSION = '0.1.3';

/**
 * Storage promise (PRD §10):
 *   projects/  durable — originals, generated clips, drafts
 *   app.db     durable — context, conversations, plans, corrections, paid results
 *   cache/     rebuildable — thumbnails, playback derivatives, audio chunks, frames
 *   settings.json  credentials — never part of a project export
 */
export const paths = {
  db: path.join(DATA_DIR, 'app.db'),
  projects: path.join(DATA_DIR, 'projects'),
  cache: path.join(DATA_DIR, 'cache'),
  tmp: path.join(DATA_DIR, 'tmp'),
  settings: path.join(DATA_DIR, 'settings.json'),
  skills: path.join(ROOT, 'skills'),
  dist: path.join(ROOT, 'dist'),
};

export const limits = {
  maxUploadMb: Number(process.env.VA_MAX_UPLOAD_MB ?? 2048),
  /** Audio is cut into chunks so one failed chunk never loses the rest. */
  audioChunkS: Number(process.env.VA_AUDIO_CHUNK_S ?? 300),
  /** Upper bound on sampled frames per source (cost control). */
  maxFrames: Number(process.env.VA_MAX_FRAMES ?? 16),
  framesPerCall: 8,
};

export function ensureDirs() {
  for (const dir of [DATA_DIR, paths.projects, paths.cache, paths.tmp]) fs.mkdirSync(dir, { recursive: true });
}

export const mediaDir = (projectId: string) => path.join(paths.projects, projectId, 'media');
export const cacheDir = (projectId: string) => path.join(paths.cache, projectId);

// ---------- Settings & credentials ----------

export interface Settings {
  openaiApiKey?: string;
  higgsfieldKeyId?: string;
  higgsfieldKeySecret?: string;
  youtubeApiKey?: string;
  demoMode?: boolean;
  /** Browser whose login yt-dlp may use, when the user opts in per download. */
  loginBrowser?: string;
  models?: { text?: string; vision?: string; transcribe?: string };
  higgsfield?: { baseUrl?: string; imageToVideoModel?: string; textToVideoModel?: string };
}

export const DEFAULT_MODELS = { text: 'gpt-6.1-sol', vision: 'gpt-6.1-sol', transcribe: 'whisper-1' };

let cached: Settings | null = null;

export function readSettings(): Settings {
  if (cached) return cached;
  try {
    cached = JSON.parse(fs.readFileSync(paths.settings, 'utf8')) as Settings;
  } catch {
    cached = {};
  }
  return cached;
}

export function writeSettings(patch: Settings) {
  const next: Settings = { ...readSettings(), ...patch };
  if (patch.models) next.models = { ...readSettings().models, ...patch.models };
  if (patch.higgsfield) next.higgsfield = { ...readSettings().higgsfield, ...patch.higgsfield };
  for (const key of Object.keys(next) as (keyof Settings)[]) if (next[key] === '' || next[key] == null) delete next[key];
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(paths.settings, JSON.stringify(next, null, 2), { mode: 0o600 });
  cached = next;
}

export function resetSettingsCache() {
  cached = null;
}

export const creds = {
  openai: () => process.env.OPENAI_API_KEY || readSettings().openaiApiKey || '',
  higgsfieldId: () => process.env.HF_API_KEY || readSettings().higgsfieldKeyId || '',
  higgsfieldSecret: () => process.env.HF_API_SECRET || readSettings().higgsfieldKeySecret || '',
  youtube: () => process.env.YOUTUBE_API_KEY || readSettings().youtubeApiKey || '',
};

export function models() {
  return { ...DEFAULT_MODELS, ...readSettings().models };
}

/** Which AI provider is live. `mock` produces labelled synthetic output and never spends money. */
export function providerName(): 'openai' | 'mock' | 'none' {
  if (process.env.VA_PROVIDER === 'mock' || readSettings().demoMode) return 'mock';
  if (creds.openai()) return 'openai';
  return 'none';
}
