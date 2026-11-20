import fs from 'node:fs';
import path from 'node:path';
import type { Acquisition, Job, Resource } from '../shared/types.ts';
import { cacheDir, paths, readSettings, writeSettings } from './config.ts';
import { HttpError, must, newId, now, q, touchProject } from './db.ts';
import { plainError, startJob, type JobContext } from './jobs.ts';
import { addResourceFromFile, resourceCols, systemFolder, uniqueName } from './library.ts';
import { run, tools } from './media.ts';

/**
 * Bulk URL download (PRD M3.2) — the guaranteed path to references from any site
 * yt-dlp supports. Every URL is its own row, so one failure never stops the rest
 * and a failed URL can be retried on its own.
 */

export const LOGIN_BROWSERS = ['chrome', 'safari', 'firefox', 'edge', 'brave'] as const;
export type LoginBrowser = (typeof LOGIN_BROWSERS)[number];

// ---------- yt-dlp runner (tests replace it) ----------

export type YtdlpRunner = (args: string[], signal?: AbortSignal) => Promise<string>;
const defaultRunner: YtdlpRunner = async (args, signal) => {
  const bin = tools(true).ytdlp;
  if (!bin) throw new HttpError(424, 'Downloading from a link needs yt-dlp on this computer.', 'Run Setup again (it installs yt-dlp), or upload the file yourself.');
  return (await run(bin, args, { signal })).stdout;
};
let ytdlp: YtdlpRunner = defaultRunner;
export function setYtdlpRunner(fn: YtdlpRunner | null) {
  ytdlp = fn ?? defaultRunner;
}
export const runYtdlp = (args: string[], signal?: AbortSignal) => ytdlp(args, signal);
export const ytdlpAvailable = () => ytdlp !== defaultRunner || Boolean(tools().ytdlp);

/** Use the person's own browser session for sites that require login. Opt-in, never stored by the app. */
export function loginArgs(useLogin: boolean, browser: string | null): string[] {
  if (!useLogin || !browser || !LOGIN_BROWSERS.includes(browser as LoginBrowser)) return [];
  return ['--cookies-from-browser', browser];
}

let httpFetch: typeof fetch = (...a) => fetch(...a);
export function setAcquisitionFetch(fn: typeof fetch | null) {
  httpFetch = fn ?? ((...a) => fetch(...a));
}

// ---------- URL handling ----------

export function platformOf(url: string): 'youtube' | 'tiktok' | 'instagram' | 'other' {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^(www|m|vm|vt)\./, '');
  } catch {
    return 'other';
  }
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'music.youtube.com') return 'youtube';
  if (host === 'tiktok.com') return 'tiktok';
  if (host === 'instagram.com') return 'instagram';
  return 'other';
}

const TRACKING = /^(utm_|si$|igsh|igshid$|fbclid$|gclid$|feature$|_r$|_t$|is_from_webapp$|sender_device$|share_)/i;

/** Canonical form used to spot duplicates: no fragment, no tracking parameters, lowercase host. */
export function normaliseUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  let out = u.toString();
  if (out.endsWith('/') && u.pathname !== '/') out = out.slice(0, -1);
  return out;
}

/** Every http(s) link in pasted text, de-duplicated in the order given. */
export function extractUrls(text: string): { urls: string[]; duplicates: number } {
  const found = text.match(/https?:\/\/[^\s<>"'`|\\^{}]+/gi) ?? [];
  const seen = new Set<string>();
  const urls: string[] = [];
  let duplicates = 0;
  for (let raw of found) {
    // Trailing punctuation from prose, and an unmatched closing bracket.
    raw = raw.replace(/[.,;:!?'"”’»]+$/u, '');
    if (raw.endsWith(')') && !raw.includes('(')) raw = raw.slice(0, -1);
    const norm = normaliseUrl(raw);
    if (!norm) continue;
    if (seen.has(norm)) {
      duplicates++;
      continue;
    }
    seen.add(norm);
    urls.push(norm);
  }
  return { urls, duplicates };
}

function ytdlpError(message: string): string {
  const s = message.toLowerCase();
  if (/private video|this video is private|private account/.test(s)) return 'This video is private.';
  if (/sign in|login|log in|cookies|not a bot|rate.?limit|unable to extract data/.test(s))
    return 'The site requires a signed-in session for this video. Turn on “Use my browser’s login” and try again, or save it yourself and upload it.';
  if (/could not copy .*cookie|cookies database|operation not permitted|permission denied/.test(s))
    return 'Your browser’s login could not be read. On a Mac, give Terminal “Full Disk Access” for Safari, or choose Chrome or Firefox.';
  if (/unsupported url/.test(s)) return 'This site is not supported, or the link does not point to a single video.';
  if (/not available|unavailable|removed|404|does not exist/.test(s)) return 'This video is unavailable — removed, region-restricted, or the link is wrong.';
  if (/unable to download|timed out|network|resolve|connection/.test(s)) return 'The site could not be reached. Downloading needs an internet connection.';
  if (/needs yt-dlp/.test(s)) return message;
  return 'The video could not be downloaded from this link.';
}

// ---------- Batches ----------

export const acquisitionsOf = (batchId: string) => q.all<Acquisition>('SELECT * FROM acquisitions WHERE batch_id = ? ORDER BY created_at, rowid', batchId);

export function recentAcquisitions(projectId: string) {
  return q.all<Acquisition>('SELECT * FROM acquisitions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 60', projectId);
}

export interface BatchOptions {
  useLogin?: boolean;
  browser?: string | null;
  /** Discovery candidates being downloaded, keyed by URL. */
  candidates?: Map<string, string>;
}

/** Queue URLs and download them in sequence in one job. URLs already in the library are not downloaded again. */
export function startBatch(projectId: string, urls: string[], opts: BatchOptions = {}): { batchId: string; job: Job | null; items: Acquisition[] } {
  if (!urls.length) throw new HttpError(400, 'No web links were found in what you pasted.', 'Paste one or more links that start with https://');
  const browser = opts.useLogin ? (opts.browser ?? readSettings().loginBrowser ?? 'chrome') : null;
  if (opts.useLogin && browser && !LOGIN_BROWSERS.includes(browser as LoginBrowser)) throw new HttpError(400, 'Choose Chrome, Safari, Firefox, Edge or Brave for the browser login.');
  if (opts.useLogin && browser) writeSettings({ loginBrowser: browser });
  const batchId = newId('bat');
  const existing = new Map(
    q
      .all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ? AND trashed_at IS NULL AND file IS NOT NULL`, projectId)
      .filter((r) => r.source.url)
      .map((r) => [normaliseUrl(r.source.url!) ?? r.source.url!, r]),
  );
  const t = now();
  const items: Acquisition[] = urls.map((url) => {
    const already = existing.get(url);
    const row: Acquisition = {
      id: newId('acq'), projectId, batchId, url, platform: platformOf(url),
      status: already ? 'done' : 'queued', error: null, note: already ? 'Already in the library' : null,
      title: already?.source.title || already?.name || '', resourceId: already?.id ?? null, candidateId: opts.candidates?.get(url) ?? null,
      useLogin: Boolean(opts.useLogin), browser, createdAt: t, updatedAt: t,
    };
    q.insert('acquisitions', row);
    if (row.candidateId) q.update('candidates', row.candidateId, already ? { status: 'acquired', resourceId: already.id } : { status: 'acquiring' });
    return row;
  });
  const queued = items.filter((i) => i.status === 'queued');
  const job = queued.length ? runQueue(projectId, batchId, queued.map((i) => i.id)) : null;
  return { batchId, job, items: acquisitionsOf(batchId) };
}

export function retryAcquisition(id: string, opts: { useLogin?: boolean; browser?: string | null } = {}): Job {
  const row = must(q.byId<Acquisition>('acquisitions', id), 'Download');
  if (row.status === 'queued' || row.status === 'downloading') throw new HttpError(409, 'This link is already being downloaded.');
  if (row.status === 'done' && row.resourceId) throw new HttpError(409, 'This link is already in the library.');
  const useLogin = opts.useLogin ?? row.useLogin;
  const browser = useLogin ? (opts.browser ?? row.browser ?? readSettings().loginBrowser ?? 'chrome') : null;
  q.update('acquisitions', id, { status: 'queued', error: null, note: null, useLogin, browser, updatedAt: now() });
  if (row.candidateId) q.update('candidates', row.candidateId, { status: 'acquiring' });
  return runQueue(row.projectId, row.batchId, [id]);
}

function runQueue(projectId: string, batchId: string, ids: string[]): Job {
  return startJob({ projectId, type: 'acquire', targetId: batchId, label: ids.length === 1 ? 'Downloading 1 video' : `Downloading ${ids.length} videos`, meta: { batchId } }, async (ctx) => {
    let failed = 0;
    for (const [n, id] of ids.entries()) {
      if (ctx.signal.aborted) break;
      const row = q.byId<Acquisition>('acquisitions', id);
      if (!row || row.status !== 'queued') continue;
      ctx.progress(n / ids.length, `${n + 1} of ${ids.length}: ${row.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}`);
      q.update('acquisitions', id, { status: 'downloading', updatedAt: now() });
      try {
        const resource = await acquireOne(row, ctx);
        q.update('acquisitions', id, { status: 'done', resourceId: resource.id, title: resource.source.title || resource.name, error: null, updatedAt: now() });
        if (row.candidateId) q.update('candidates', row.candidateId, { status: 'acquired', resourceId: resource.id });
      } catch (err) {
        if (ctx.signal.aborted) break;
        failed++;
        q.update('acquisitions', id, { status: 'failed', error: ytdlpError(plainError(err)), updatedAt: now() });
        if (row.candidateId) q.update('candidates', row.candidateId, { status: 'failed' });
      }
    }
    if (ctx.signal.aborted) {
      for (const id of ids) {
        const row = q.byId<Acquisition>('acquisitions', id);
        if (row && (row.status === 'queued' || row.status === 'downloading')) {
          q.update('acquisitions', id, { status: 'stopped', note: 'Stopped', updatedAt: now() });
          if (row.candidateId) q.update('candidates', row.candidateId, { status: 'candidate' });
        }
      }
      return 'stopped';
    }
    touchProject(projectId);
    if (failed === ids.length) return 'failed';
    return failed ? 'partial' : 'completed';
  });
}

async function acquireOne(row: Acquisition, ctx: JobContext): Promise<Resource> {
  const login = loginArgs(row.useLogin, row.browser);
  const base = path.join(paths.tmp, newId('res'));
  const metaText = await runYtdlp(['--dump-single-json', '--no-playlist', '--no-warnings', ...login, row.url], ctx.signal);
  const meta = JSON.parse(metaText) as Record<string, unknown>;
  ctx.check();
  await runYtdlp(['--no-playlist', '--no-warnings', ...login, '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*[height<=1080]+ba/b', '--merge-output-format', 'mp4', '-o', `${base}.%(ext)s`, row.url], ctx.signal);
  const file = fs.readdirSync(paths.tmp).map((f) => path.join(paths.tmp, f)).find((f) => f.startsWith(`${base}.`) && !f.endsWith('.part'));
  if (!file) throw new Error('The download finished but no file was produced.');
  const num = (k: string) => (typeof meta[k] === 'number' ? (meta[k] as number) : null);
  const str = (k: string) => (typeof meta[k] === 'string' ? (meta[k] as string) : '');
  const upload = str('upload_date');
  const title = (str('title') || 'Downloaded video').replace(/[\\/:*?"<>|\n\r]/g, ' ').replace(/\s+/g, ' ').slice(0, 90).trim();
  const thumbnailUrl = str('thumbnail') || bestThumb(meta.thumbnails);
  const resource = await addResourceFromFile({
    projectId: row.projectId,
    folderId: systemFolder(row.projectId, 'references').id,
    tmpPath: file,
    name: `${title}${path.extname(file)}`,
    origin: row.candidateId ? 'discovery' : 'url',
    source: {
      url: row.url,
      platform: row.platform,
      title: str('title'),
      creator: str('uploader') || str('channel') || str('creator'),
      description: str('description').slice(0, 600),
      uploadDate: /^\d{8}$/.test(upload) ? `${upload.slice(0, 4)}-${upload.slice(4, 6)}-${upload.slice(6)}` : undefined,
      thumbnailUrl: thumbnailUrl || undefined,
      retrievedAt: now(),
      metrics: { views: num('view_count'), likes: num('like_count'), comments: num('comment_count'), shares: num('repost_count') },
    },
  });
  // The platform's thumbnail is cache: if it is cleared, a frame from the video replaces it.
  if (thumbnailUrl) await cacheThumbnail(thumbnailUrl, path.join(cacheDir(row.projectId), resource.id, 'thumb.jpg')).catch(() => undefined);
  return resource;
}

export function bestThumb(thumbs: unknown): string {
  if (!Array.isArray(thumbs) || !thumbs.length) return '';
  const list = thumbs.filter((t) => t && typeof t === 'object' && typeof (t as { url?: unknown }).url === 'string') as { url: string; width?: number; id?: string }[];
  const cover = list.find((t) => t.id === 'cover' || t.id === 'originCover');
  if (cover) return cover.url;
  return [...list].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? '';
}

export async function cacheThumbnail(url: string, dest: string) {
  if (fs.existsSync(dest)) return dest;
  const res = await httpFetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`thumbnail ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 200) throw new Error('thumbnail too small');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
  return dest;
}

/** A link-only record: clearly not a download, never ready for local analysis. */
export function addLink(projectId: string, url: string): Resource {
  const norm = normaliseUrl(url);
  if (!norm) throw new HttpError(400, 'That does not look like a web address.');
  const folderId = systemFolder(projectId, 'references').id;
  const resource: Resource = {
    id: newId('res'), projectId, folderId, name: uniqueName('resource', projectId, folderId, norm.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70)), kind: 'link', mime: '', ext: '', size: null, duration: null, width: null, height: null,
    file: null, origin: 'link', source: { url: norm, platform: platformOf(norm), retrievedAt: now(), note: 'External link — not acquired' }, selected: false, productionUse: false, textStatus: 'none', media: {}, createdAt: now(), trashedAt: null, trashBatch: null,
  };
  q.insert('resources', resource);
  return resource;
}
