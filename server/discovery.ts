import { formatOf, type Candidate, type DiscoveryPlan, type DiscoveryPlatform, type DiscoveryRun, type Job, type PlatformOutcome, type VideoFormat } from '../shared/types.ts';
import { bestThumb, loginArgs, normaliseUrl, platformOf, runYtdlp, startBatch, ytdlpAvailable } from './acquisition.ts';
import { callSkill } from './ai/llm.ts';
import { creds, providerName, readSettings } from './config.ts';
import { HttpError, must, newId, now, q, touchProject } from './db.ts';
import { startJob, type JobContext } from './jobs.ts';
import { contextOf, projectOf } from './creative.ts';

/**
 * Discovery (PRD M3.1): find real, popular, reference-worthy videos for a creative intent.
 *
 * Sources, all run on the user's own computer through yt-dlp — no paid services:
 *  - YouTube: keyword search, with YouTube's own Shorts filter for short-form.
 *  - TikTok: keyword and hashtag search are not available, so Discover reads the recent
 *    videos of creators known for the genre (suggested by the planner or typed by the user).
 *  - Instagram: account pages need a login; tried with the user's own browser login when
 *    they opt in, otherwise reported as unavailable.
 *  - YouTube Data API: an extra source when a key is configured.
 * Nothing here defeats CAPTCHAs, request signing or bot protection: a blocked platform is reported.
 */

export { platformOf };
export const PLATFORMS: DiscoveryPlatform[] = ['youtube', 'tiktok', 'instagram'];

let httpFetch: typeof fetch = (...args) => fetch(...args);
/** Tests replace the network for the YouTube Data API. */
export function setDiscoveryFetch(fn: typeof fetch | null) {
  httpFetch = fn ?? ((...args) => fetch(...args));
}

export function capabilities() {
  const dl = ytdlpAvailable();
  const missing = 'Needs yt-dlp on this computer (Setup installs it)';
  return {
    acquisitionReady: dl,
    platforms: [
      { platform: 'youtube', discovery: dl ? `Keyword search with view counts; Shorts and long-form searched separately${creds.youtube() ? ', plus the YouTube Data API' : ''}` : missing, verified: dl, acquisition: dl ? 'Public videos' : missing },
      { platform: 'tiktok', discovery: dl ? 'Recent videos of creators known for the genre, with views, likes, comments and shares. TikTok cannot be searched by keyword or hashtag from outside the app.' : missing, verified: dl, acquisition: dl ? 'Public videos' : missing },
      { platform: 'instagram', discovery: dl ? 'Only with “Use my browser’s login”: recent videos of suggested accounts. Without a login Instagram does not list videos.' : missing, verified: false, acquisition: dl ? 'Public videos; some need your browser’s login' : missing },
    ],
  };
}

/** Percentile rank inside one result set: 0 = lowest, 1 = highest. */
export function percentile(values: (number | null)[]): (number | null)[] {
  const present = values.filter((v): v is number => v != null).sort((a, b) => a - b);
  if (present.length < 2) return values.map((v) => (v == null ? null : 0.5));
  return values.map((v) => (v == null ? null : present.filter((p) => p < v).length / (present.length - 1)));
}

export { formatOf };

// YouTube's own search filters: type=video, and type=Shorts.
const YT_FILTER: Record<VideoFormat, string> = { long: 'EgIQAQ%253D%253D', short: 'EgIQCQ%253D%253D' };

interface Found {
  platform: DiscoveryPlatform;
  url: string;
  title: string;
  creator: string;
  description: string;
  thumb: string;
  durationS: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  uploadDate: string | null;
  format: VideoFormat | null;
  via: string;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const ymd = (v: unknown) => {
  const s = str(v);
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : null;
};

function parseEntries(stdout: string, platform: DiscoveryPlatform, via: string, fallbackCreator = ''): Found[] {
  const out: Found[] = [];
  for (const line of stdout.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const url = str(e.webpage_url) || str(e.url) || (platform === 'youtube' && str(e.id) ? `https://www.youtube.com/watch?v=${str(e.id)}` : '');
    if (!/^https?:\/\//.test(url)) continue;
    // Search results can include channels and playlists; only single videos are kept.
    if (platform === 'youtube' && !/\/watch\?v=|\/shorts\//.test(url)) continue;
    if (platform === 'tiktok' && !/\/video\/\d+/.test(url)) continue;
    const durationS = num(e.duration);
    const ts = num(e.timestamp);
    out.push({
      platform,
      url,
      title: (str(e.title) || str(e.description)).replace(/\s+/g, ' ').slice(0, 160) || 'Untitled',
      creator: str(e.channel) || str(e.uploader) || str(e.creator) || fallbackCreator,
      description: str(e.description).slice(0, 400),
      thumb: bestThumb(e.thumbnails) || str(e.thumbnail),
      durationS,
      views: num(e.view_count),
      likes: num(e.like_count),
      comments: num(e.comment_count),
      shares: num(e.repost_count),
      uploadDate: ymd(e.upload_date) ?? (ts ? new Date(ts * 1000).toISOString().slice(0, 10) : null),
      format: formatOf(platform, url, durationS, num(e.width), num(e.height)),
      via,
    });
  }
  return out;
}

/** One key per video, whatever form the link takes. */
export function videoKey(url: string): string {
  const yt = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(url);
  if (yt) return `yt:${yt[1]}`;
  const tt = /tiktok\.com\/.*\/video\/(\d+)/.exec(url);
  if (tt) return `tt:${tt[1]}`;
  const ig = /instagram\.com\/(?:p|reels?)\/([\w-]+)/.exec(url);
  if (ig) return `ig:${ig[1]}`;
  return normaliseUrl(url) ?? url;
}

const cleanHandle = (h: string) => h.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?(tiktok|instagram)\.com\/@?/i, '').replace(/[/?#].*$/, '');
const validHandle = (h: string) => /^[A-Za-z0-9._]{2,30}$/.test(h);

/** Parse "@name, tiktok:@other, instagram:@third" typed by the user. */
export function parseCreatorInput(text: string): DiscoveryPlan['creators'] {
  const out: DiscoveryPlan['creators'] = [];
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(tiktok|instagram|youtube|tt|ig|yt):(.+)$/i.exec(part);
    const platforms: DiscoveryPlatform[] = m
      ? [({ tt: 'tiktok', ig: 'instagram', yt: 'youtube' } as Record<string, DiscoveryPlatform>)[m[1].toLowerCase()] ?? (m[1].toLowerCase() as DiscoveryPlatform)]
      : /tiktok\.com/i.test(part) ? ['tiktok'] : /instagram\.com/i.test(part) ? ['instagram'] : ['tiktok', 'instagram', 'youtube'];
    const handle = cleanHandle(m ? m[2] : part);
    if (!validHandle(handle)) continue;
    for (const platform of platforms) out.push({ platform, handle, name: handle, why: 'Added by you', suggested: false });
  }
  return out;
}

async function plan(instruction: string, context: Record<string, string>, signal: AbortSignal): Promise<DiscoveryPlan> {
  if (providerName() === 'none') return { queries: [instruction.slice(0, 80)], hashtags: [], creators: [] };
  const raw = (await callSkill('discovery-scout', { mode: 'plan', instruction, context }, { signal })) as {
    queries?: unknown;
    hashtags?: unknown;
    creators?: unknown;
  };
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean) : []);
  const creators: DiscoveryPlan['creators'] = [];
  for (const c of Array.isArray(raw.creators) ? raw.creators : []) {
    if (!c || typeof c !== 'object') continue;
    const o = c as Record<string, unknown>;
    const platform = String(o.platform ?? '').toLowerCase() as DiscoveryPlatform;
    if (!PLATFORMS.includes(platform)) continue;
    const name = String(o.name ?? '').trim().slice(0, 60);
    const handle = cleanHandle(String(o.handle ?? ''));
    if (platform !== 'youtube' && !validHandle(handle)) continue;
    if (platform === 'youtube' && !name && !handle) continue;
    creators.push({ platform, handle, name: name || handle, why: String(o.why ?? '').slice(0, 160), suggested: true });
  }
  return {
    queries: list(raw.queries).slice(0, 4).length ? list(raw.queries).slice(0, 4) : [instruction.slice(0, 80)],
    hashtags: list(raw.hashtags).map((h) => h.replace(/^#/, '').replace(/\s+/g, '')).filter((h) => /^[\p{L}\p{N}_]{2,40}$/u.test(h)).slice(0, 4),
    creators: creators.slice(0, 9),
  };
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

interface YtSource {
  url: string;
  via: string;
  creator?: string;
}

/** One YouTube page through yt-dlp: a search, a hashtag's Shorts, or a creator's Shorts or videos tab. */
async function readYouTube(sources: YtSource[], perSource: number, ctx: JobContext): Promise<{ found: Found[]; errors: string[] }> {
  const errors: string[] = [];
  const results = await inBatches(sources, 4, async (src) => {
    ctx.check();
    try {
      const stdout = await runYtdlp(['--flat-playlist', '--dump-json', '--no-warnings', '--playlist-end', String(perSource), src.url], ctx.signal);
      return parseEntries(stdout, 'youtube', src.via, src.creator);
    } catch (err) {
      errors.push(String((err as Error).message));
      return [];
    }
  });
  return { found: results.flat(), errors };
}

const searchUrl = (q: string, format: VideoFormat) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${YT_FILTER[format]}`;

/**
 * YouTube sources for a plan. Keyword search covers long-form well; YouTube's Shorts filter is
 * unreliable for multi-word searches, so short-form also reads hashtag Shorts pages and the
 * Shorts tab of creators known for the genre.
 */
export function youtubeSources(plan: DiscoveryPlan, formats: VideoFormat[], topic: string): YtSource[] {
  const out: YtSource[] = [];
  const creators = plan.creators.filter((c) => c.platform === 'youtube').slice(0, 3);
  const tag = (c: DiscoveryPlan['creators'][number]) => `${c.name || c.handle}${c.suggested ? ' (suggested by the assistant)' : ''}`;
  for (const format of formats) {
    for (const q of plan.queries.slice(0, 3)) out.push({ url: searchUrl(q, format), via: `YouTube search “${q}”` });
    for (const c of creators) {
      if (validHandle(c.handle)) out.push({ url: `https://www.youtube.com/@${c.handle}/${format === 'short' ? 'shorts' : 'videos'}`, via: `${format === 'short' ? 'Shorts' : 'Videos'} of ${tag(c)}`, creator: c.name || c.handle });
      else out.push({ url: searchUrl(`${c.name} ${topic}`, format), via: tag(c) });
    }
    if (format === 'short') for (const h of plan.hashtags.slice(0, 2)) out.push({ url: `https://www.youtube.com/hashtag/${encodeURIComponent(h.toLowerCase())}/shorts`, via: `YouTube Shorts tagged #${h}` });
    else for (const h of plan.hashtags.slice(0, 1)) out.push({ url: searchUrl(`#${h}`, format), via: `YouTube search “#${h}”` });
  }
  return out;
}

async function crawlAccounts(platform: 'tiktok' | 'instagram', creators: DiscoveryPlan['creators'], perAccount: number, login: string[], ctx: JobContext) {
  const found: Found[] = [];
  const notes: string[] = [];
  let blocked = false;
  for (const c of creators) {
    if (ctx.signal.aborted || blocked) break;
    const url = platform === 'tiktok' ? `https://www.tiktok.com/@${c.handle}` : `https://www.instagram.com/${c.handle}/`;
    const via = `Recent videos of @${c.handle}${c.suggested ? ' (suggested by the assistant)' : ''}`;
    try {
      const stdout = await runYtdlp(['--flat-playlist', '--dump-json', '--no-warnings', '--playlist-end', String(perAccount), ...login, url], ctx.signal);
      const items = parseEntries(stdout, platform, via);
      if (!items.length) notes.push(`@${c.handle}: no videos listed`);
      found.push(...items);
    } catch (err) {
      const m = String((err as Error).message).toLowerCase();
      if (platform === 'instagram' && /login|unable to extract|cookies|rate/.test(m)) blocked = true;
      else if (/captcha|verify|blocked|429|rate/.test(m)) blocked = true;
      else notes.push(`@${c.handle}: ${/does not have any videos|not found|doesn.t exist|404|unable to find/.test(m) ? 'account not found or has no videos' : 'could not be read'}`);
    }
  }
  return { found, notes, blocked };
}

interface YtApiVideo {
  id: string;
  snippet?: { title?: string; description?: string; channelTitle?: string; publishedAt?: string; thumbnails?: { medium?: { url?: string } } };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
}

const isoDuration = (d?: string) => {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d ?? '');
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null;
};

async function searchYouTubeApi(queries: string[], ctx: JobContext): Promise<Found[]> {
  const call = async <T,>(endpoint: string, params: Record<string, string>): Promise<T> => {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
    for (const [k, v] of Object.entries({ ...params, key: creds.youtube() })) url.searchParams.set(k, v);
    const res = await httpFetch(url, { signal: ctx.signal });
    if (!res.ok) throw new Error(res.status === 403 ? 'The YouTube API key is invalid, restricted or out of daily quota.' : `YouTube API error (${res.status}).`);
    return (await res.json()) as T;
  };
  const ids = new Set<string>();
  for (const query of queries.slice(0, 3)) {
    const res = await call<{ items?: { id?: { videoId?: string } }[] }>('search', { part: 'id', type: 'video', q: query, maxResults: '10', order: 'relevance' });
    for (const item of res.items ?? []) if (item.id?.videoId) ids.add(item.id.videoId);
  }
  if (!ids.size) return [];
  const res = await call<{ items?: YtApiVideo[] }>('videos', { part: 'snippet,statistics,contentDetails', id: [...ids].slice(0, 50).join(',') });
  const n = (s?: string) => (s == null || s === '' ? null : Number(s));
  return (res.items ?? []).map((v) => {
    const url = `https://www.youtube.com/watch?v=${v.id}`;
    const durationS = isoDuration(v.contentDetails?.duration);
    return {
      platform: 'youtube' as const, url, title: v.snippet?.title ?? 'Untitled', creator: v.snippet?.channelTitle ?? '', description: (v.snippet?.description ?? '').slice(0, 400),
      thumb: v.snippet?.thumbnails?.medium?.url ?? '', durationS, views: n(v.statistics?.viewCount), likes: n(v.statistics?.likeCount), comments: n(v.statistics?.commentCount), shares: null,
      uploadDate: v.snippet?.publishedAt?.slice(0, 10) ?? null, format: formatOf('youtube', url, durationS), via: 'YouTube Data API search',
    };
  });
}

/** Relevance gates first, then popularity inside the same platform and format. */
export function rank<T extends Found>(items: (T & { relevance: number | null })[], limit: number) {
  const groups = new Map<string, (T & { relevance: number | null })[]>();
  for (const item of items) {
    const key = `${item.platform}|${item.format}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const scored: (T & { relevance: number | null; popularity: number | null; score: number })[] = [];
  for (const group of groups.values()) {
    const ages = group.map((g) => (g.uploadDate ? Math.max(1, (Date.now() - Date.parse(g.uploadDate)) / 864e5) : null));
    // Views per day when the upload date is known; otherwise raw views (rank only within this group).
    const reach = percentile(group.map((g, i) => (g.views == null ? null : ages[i] ? g.views / ages[i]! : g.views)));
    const engagement = percentile(group.map((g) => (g.views && (g.likes != null || g.comments != null) ? ((g.likes ?? 0) + (g.comments ?? 0) + (g.shares ?? 0)) / g.views : null)));
    group.forEach((g, i) => {
      const parts = [reach[i], engagement[i]].filter((p): p is number => p != null);
      const popularity = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
      scored.push({ ...g, popularity, score: (g.relevance ?? 0.5) * 0.6 + (popularity ?? 0) * 0.4 });
    });
  }
  return scored
    .filter((s) => s.relevance == null || s.relevance >= 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Which videos are sent to the relevance judge: the most viewed few from each search or page,
 * taken in turn, up to a cap per platform and format. Taking from every source in turn stops one
 * very popular but loosely related page (e.g. a broad hashtag) from crowding out the rest.
 */
export function shortlistForJudging<T extends Found>(items: T[], perSource: number, perGroup: number): T[] {
  const groups = new Map<string, Map<string, T[]>>();
  for (const f of items) {
    const g = `${f.platform}|${f.format ?? 'long'}`;
    if (!groups.has(g)) groups.set(g, new Map());
    const bySource = groups.get(g)!;
    if (!bySource.has(f.via)) bySource.set(f.via, []);
    bySource.get(f.via)!.push(f);
  }
  const out: T[] = [];
  for (const bySource of groups.values()) {
    const queues = [...bySource.values()].map((list) => [...list].sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, perSource));
    const picked: T[] = [];
    for (let round = 0; picked.length < perGroup && queues.some((q) => q.length > round); round++)
      for (const q of queues) if (q[round] && picked.length < perGroup) picked.push(q[round]);
    out.push(...picked);
  }
  return out;
}

export interface DiscoveryOptions {
  instruction: string;
  formats?: VideoFormat[];
  platforms?: DiscoveryPlatform[];
  creators?: string;
  useLogin?: boolean;
  browser?: string | null;
}

export function startDiscovery(projectId: string, opts: DiscoveryOptions): { job: Job; run: DiscoveryRun } {
  const project = projectOf(projectId);
  const instruction = opts.instruction.trim() || contextOf(project).objective || '';
  if (!instruction) throw new HttpError(400, 'Describe what you want to make.', 'For example: “funny cat videos”, “phone unboxing”, “skincare routine”.');
  if (!ytdlpAvailable()) throw new HttpError(424, 'Discover needs yt-dlp on this computer.', 'Run Setup again — it installs yt-dlp. Meanwhile you can paste links you already have.');
  const formats: VideoFormat[] = opts.formats?.length ? opts.formats.filter((f) => f === 'short' || f === 'long') : ['short', 'long'];
  const platforms = opts.platforms?.length ? opts.platforms.filter((p) => PLATFORMS.includes(p)) : PLATFORMS;
  const browser = opts.useLogin ? (opts.browser ?? readSettings().loginBrowser ?? 'chrome') : null;
  const login = loginArgs(Boolean(opts.useLogin), browser);
  const run: DiscoveryRun = { id: newId('run'), projectId, instruction, basis: { method: '', scope: '', limits: [], queries: [] }, status: 'processing', createdAt: now() };
  q.insert('discovery_runs', run);

  const job = startJob(
    { projectId, type: 'discovery', targetId: run.id, label: 'Finding references' },
    async (ctx) => {
      const retrievedAt = now();
      const limits: string[] = [];
      ctx.progress(0.05, 'Planning the search');
      const searchPlan = await plan(instruction, contextOf(project), ctx.signal);
      const typed = parseCreatorInput(opts.creators ?? '');
      searchPlan.creators = [...typed, ...searchPlan.creators.filter((c) => !typed.some((t) => t.platform === c.platform && t.handle.toLowerCase() === c.handle.toLowerCase()))];
      if (providerName() === 'none') limits.push('No AI provider is configured: your words were searched as typed, no creators were suggested, and relevance was not judged.');
      ctx.check();

      const outcomes: PlatformOutcome[] = [];
      const pool: Found[] = [];
      const topic = searchPlan.queries[0] ?? instruction;

      if (platforms.includes('youtube')) {
        ctx.progress(0.15, 'Searching YouTube');
        const sources = youtubeSources(searchPlan, formats, topic);
        const { found, errors } = await readYouTube(sources, 12, ctx);
        if (creds.youtube()) {
          try {
            pool.push(...(await searchYouTubeApi(searchPlan.queries, ctx)));
          } catch (err) {
            limits.push(String((err as Error).message));
          }
        }
        pool.push(...found);
        const blockedYt = !found.length && errors.some((e) => /not a bot|sign in|429|captcha/i.test(e));
        outcomes.push({
          platform: 'youtube',
          status: found.length ? 'ok' : blockedYt ? 'blocked' : 'no_results',
          found: found.length,
          note: found.length ? `${sources.length} searches and pages` : blockedYt ? 'YouTube asked for a sign-in check. Turn on “Use my browser’s login”, or paste links.' : errors.length ? 'YouTube could not be searched right now.' : 'No videos found.',
        });
      } else outcomes.push({ platform: 'youtube', status: 'not_requested', found: 0, note: '' });

      for (const platform of ['tiktok', 'instagram'] as const) {
        if (!platforms.includes(platform)) {
          outcomes.push({ platform, status: 'not_requested', found: 0, note: '' });
          continue;
        }
        if (platform === 'instagram' && !login.length && !formats.includes('short')) {
          outcomes.push({ platform, status: 'not_requested', found: 0, note: 'Instagram videos are short-form.' });
          continue;
        }
        const accounts = searchPlan.creators.filter((c) => c.platform === platform).slice(0, 4);
        const label = platform === 'tiktok' ? 'TikTok' : 'Instagram';
        if (!accounts.length) {
          outcomes.push({ platform, status: 'no_results', found: 0, note: `${label} cannot be searched by keyword. Add an account to look at, e.g. “${platform === 'tiktok' ? 'tiktok' : 'instagram'}:@creator”.` });
          continue;
        }
        ctx.progress(platform === 'tiktok' ? 0.4 : 0.55, `Reading ${label} accounts`);
        const { found, notes, blocked } = await crawlAccounts(platform, platform === 'instagram' && !login.length ? accounts.slice(0, 1) : accounts, 30, login, ctx);
        pool.push(...found);
        outcomes.push({
          platform,
          status: found.length ? 'ok' : blocked ? 'blocked' : 'no_results',
          found: found.length,
          note: blocked
            ? platform === 'instagram'
              ? login.length
                ? 'Instagram did not list videos even with your browser’s login. Paste links instead.'
                : 'Instagram requires login to list an account’s videos. Turn on “Use my browser’s login”, or paste links instead.'
              : 'TikTok blocked the request. Paste links instead.'
            : [`${accounts.length} account${accounts.length === 1 ? '' : 's'}`, ...notes].join(' · '),
        });
      }
      ctx.check();

      // One entry per video; only the formats asked for.
      const seen = new Set<string>();
      const deduped = pool.filter((f) => {
        const key = videoKey(f.url);
        if (seen.has(key) || (f.format && !formats.includes(f.format))) return false;
        seen.add(key);
        return true;
      });
      const unique = shortlistForJudging(deduped, 12, 60);

      // Relevance is judged without view counts, so popularity cannot sway it.
      const judged = new Map<string, { relevance: number; reason: string }>();
      if (providerName() !== 'none' && unique.length) {
        ctx.progress(0.7, 'Judging which videos fit');
        const ids = unique.map((_, i) => `c${i}`);
        const batches: number[] = [];
        for (let i = 0; i < unique.length; i += 30) batches.push(i);
        // Batches are judged in parallel.
        const outs = await Promise.all(
          batches.map(
            (i) =>
              callSkill(
                'discovery-scout',
                { mode: 'judge', instruction, candidates: unique.slice(i, i + 30).map((f, j) => ({ id: ids[i + j], title: f.title, description: f.description.slice(0, 240), creator: f.creator, platform: f.platform, format: f.format })) },
                { signal: ctx.signal },
              ) as Promise<{ judgements?: { id: string; relevance: number; reason: string }[] }>,
          ),
        );
        ctx.check();
        for (const out of outs) for (const j of out.judgements ?? []) judged.set(String(j.id), { relevance: Math.max(0, Math.min(1, Number(j.relevance) || 0)), reason: String(j.reason ?? '').slice(0, 200) });
      }
      const withRelevance = unique.map((f, i) => ({ ...f, relevance: judged.get(`c${i}`)?.relevance ?? null, reason: judged.get(`c${i}`)?.reason ?? '' }));
      const kept = formats.flatMap((format) => rank(withRelevance.filter((f) => (f.format ?? 'long') === format), 15));

      for (const k of kept) {
        q.insert('candidates', {
          id: newId('cnd'), runId: run.id, projectId, platform: k.platform, url: k.url, title: k.title, creator: k.creator, thumb: k.thumb,
          metrics: { views: k.views, likes: k.likes, comments: k.comments, shares: k.shares, ageDays: k.uploadDate ? Math.round((Date.now() - Date.parse(k.uploadDate)) / 864e5) : null },
          retrievedAt, reason: k.reason, scores: { relevance: k.relevance, popularity: k.popularity }, kind: 'verified', status: 'candidate', resourceId: null,
          format: k.format ?? 'long', meta: { description: k.description.slice(0, 300), durationS: k.durationS, uploadDate: k.uploadDate, via: k.via },
        });
      }

      const counted = outcomes.filter((o) => o.status !== 'not_requested');
      const method =
        'Discover plans searches and looks up creators known for this kind of video, then judges how well each video fits your request from its title and description — without seeing view counts. Videos that do not fit are dropped however popular they are. The rest are ordered by fit, then by popularity compared only with videos from the same platform and format (views per day where the upload date is known, otherwise views; plus likes, comments and shares per view where public).';
      const scope = `${counted.map((o) => `${o.platform === 'youtube' ? 'YouTube' : o.platform === 'tiktok' ? 'TikTok' : 'Instagram'} ${o.found}`).join(' · ')} videos compared · ${formats.length === 2 ? 'short- and long-form' : formats[0] === 'short' ? 'short-form only' : 'long-form only'} · retrieved ${retrievedAt.slice(0, 16).replace('T', ' ')} UTC`;
      limits.push(
        'Popularity is compared within one platform and format only; numbers from different platforms are not comparable.',
        'YouTube search results include views and duration; likes, comments and upload date are only known for YouTube videos after download (or with a YouTube Data API key).',
        'High numbers do not show that a particular creative technique caused them.',
      );
      if (searchPlan.creators.some((c) => c.suggested)) limits.push('Creators marked “suggested by the assistant” come from the model’s general knowledge, not a verified ranking.');
      q.update('discovery_runs', run.id, { status: 'complete', basis: { method, scope, limits: [...new Set(limits)], queries: searchPlan.queries, plan: searchPlan, platforms: outcomes, formats } });
      touchProject(projectId);
    },
    { onSettled: (status) => status !== 'completed' && q.update('discovery_runs', run.id, { status: status === 'stopped' ? 'stopped' : 'failed' }) },
  );
  return { job, run };
}

export function discoveryRuns(projectId: string): DiscoveryRun[] {
  const runs = q.all<DiscoveryRun>('SELECT * FROM discovery_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 5', projectId);
  for (const r of runs) r.candidates = q.all<Candidate>('SELECT * FROM candidates WHERE run_id = ? ORDER BY rowid', r.id);
  return runs;
}

export const candidateOf = (id: string) => must(q.byId<Candidate & { projectId: string }>('candidates', id), 'Candidate');

/** Download chosen discovery results through the bulk pipeline. */
export function downloadCandidates(projectId: string, ids: string[], opts: { useLogin?: boolean; browser?: string | null }) {
  const candidates = ids.map(candidateOf).filter((c) => c.projectId === projectId && c.kind === 'verified');
  if (!candidates.length) throw new HttpError(400, 'Choose at least one video to download.');
  const urls = candidates.map((c) => normaliseUrl(c.url) ?? c.url);
  return startBatch(projectId, urls, { ...opts, candidates: new Map(candidates.map((c, i) => [urls[i], c.id])) });
}
