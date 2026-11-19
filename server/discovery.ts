import fs from 'node:fs';
import path from 'node:path';
import type { Candidate, DiscoveryRun, Job, Resource } from '../shared/types.ts';
import { callSkill } from './ai/llm.ts';
import { creds, paths, providerName } from './config.ts';
import { HttpError, must, newId, now, q, touchProject } from './db.ts';
import { startJob } from './jobs.ts';
import { addResourceFromFile, systemFolder, uniqueName } from './library.ts';
import { run, tools } from './media.ts';
import { contextOf, projectOf } from './creative.ts';

/**
 * Discovery (PRD M3). What is real today:
 *  - YouTube: search + platform "most popular" chart + public metrics through the
 *    official Data API (needs a free API key).
 *  - TikTok / Instagram: no official discovery API a course project can use, so the
 *    app prepares platform search links and labels them as such.
 *  - Paste-a-URL acquisition through yt-dlp on the user's machine for any web video
 *    page it supports (the three platforms above and many other sites), for videos
 *    that are publicly accessible. No login or restriction bypass.
 */

export const PLATFORMS = ['youtube', 'tiktok', 'instagram'] as const;
type Platform = (typeof PLATFORMS)[number];

let httpFetch: typeof fetch = (...args) => fetch(...args);
/** Tests replace the network. */
export function setDiscoveryFetch(fn: typeof fetch | null) {
  httpFetch = fn ?? ((...args) => fetch(...args));
}

export function platformOf(url: string): Platform | 'other' {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\.|^m\.|^vm\.|^vt\./, '');
  } catch {
    return 'other';
  }
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'music.youtube.com') return 'youtube';
  if (host === 'tiktok.com') return 'tiktok';
  if (host === 'instagram.com') return 'instagram';
  return 'other';
}

export function capabilities() {
  const hasYt = Boolean(creds.youtube());
  const dl = Boolean(tools().ytdlp);
  const acquire = dl ? 'Public videos, through yt-dlp on this computer' : 'Needs yt-dlp installed on this computer';
  return {
    acquisitionReady: dl,
    platforms: [
      { platform: 'youtube', discovery: hasYt ? 'Search, “most popular” chart by category and region, public view/like/comment counts' : 'Search links only — add a YouTube Data API key in Settings for metrics and the trending chart', verified: hasYt, acquisition: acquire },
      { platform: 'tiktok', discovery: 'Search links only. TikTok has no discovery API open to a course project, so no metrics or trend ranking are claimed.', verified: false, acquisition: acquire },
      { platform: 'instagram', discovery: 'Search links only. Instagram has no public discovery API, so no metrics or trend ranking are claimed.', verified: false, acquisition: `${acquire}. Many Instagram videos require login and cannot be acquired.` },
    ],
  };
}

const YT_CATEGORIES: Record<string, string> = {
  'film & animation': '1', 'autos & vehicles': '2', music: '10', 'pets & animals': '15', sports: '17', 'travel & events': '19', gaming: '20',
  'people & blogs': '22', comedy: '23', entertainment: '24', 'news & politics': '25', 'howto & style': '26', education: '27', 'science & technology': '28',
};

interface YtVideo {
  id: string;
  snippet?: { title?: string; description?: string; channelTitle?: string; publishedAt?: string; thumbnails?: { medium?: { url?: string } } };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
}

async function yt<T>(endpoint: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries({ ...params, key: creds.youtube() })) url.searchParams.set(k, v);
  const res = await httpFetch(url, { signal });
  if (!res.ok) {
    if (res.status === 403) throw new Error('YouTube rejected the request: the API key is invalid, restricted, or out of daily quota.');
    throw new Error(`YouTube returned an error (${res.status}).`);
  }
  return (await res.json()) as T;
}

/** Percentile rank inside one result set: 0 = lowest, 1 = highest. */
export function percentile(values: (number | null)[]): (number | null)[] {
  const present = values.filter((v): v is number => v != null).sort((a, b) => a - b);
  if (present.length < 2) return values.map((v) => (v == null ? null : 0.5));
  return values.map((v) => (v == null ? null : present.filter((p) => p < v).length / (present.length - 1)));
}

const searchLinks = (platform: Platform, query: string) =>
  ({
    youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    tiktok: `https://www.tiktok.com/search?q=${encodeURIComponent(query)}`,
    instagram: `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(query)}`,
  })[platform];

export function startDiscovery(projectId: string, opts: { instruction: string; region: string; days: number }): { job: Job; run: DiscoveryRun } {
  const project = projectOf(projectId);
  const instruction = opts.instruction.trim() || contextOf(project).objective || '';
  if (!instruction) throw new HttpError(400, 'Describe what you are looking for.', 'For example: “short product demos for reusable water bottles”.');
  const region = (opts.region || 'US').toUpperCase().slice(0, 2);
  const days = Math.max(7, Math.min(365, opts.days || 90));
  const discoveryRun: DiscoveryRun = { id: newId('run'), projectId, instruction, basis: { method: '', scope: '', limits: [], queries: [] }, status: 'processing', createdAt: now() };
  q.insert('discovery_runs', discoveryRun);

  const job = startJob(
    { projectId, type: 'discovery', targetId: discoveryRun.id, label: 'Finding references' },
    async (ctx) => {
      const retrievedAt = now();
      const limits: string[] = [];
      let queries = [instruction.slice(0, 80)];
      let category = '';
      if (providerName() !== 'none') {
        ctx.progress(0.1, 'Planning searches');
        const planned = (await callSkill('discovery-scout', { mode: 'queries', instruction, context: contextOf(project) }, { signal: ctx.signal })) as { queries?: unknown; category?: unknown };
        if (Array.isArray(planned.queries) && planned.queries.length) queries = planned.queries.map(String).filter(Boolean).slice(0, 5);
        category = String(planned.category ?? '');
      } else limits.push('No AI provider is configured, so your instruction was used as the only search query and relevance was not judged.');

      const add = (c: Omit<Candidate, 'id' | 'runId' | 'status' | 'resourceId' | 'retrievedAt'>) =>
        q.insert('candidates', { id: newId('cnd'), runId: discoveryRun.id, projectId, retrievedAt, status: 'candidate', resourceId: null, ...c });

      let method = 'Search links only. No popularity data was retrieved, so nothing here is ranked as popular or trending.';
      let scope = `Retrieved ${retrievedAt.slice(0, 16).replace('T', ' ')} UTC`;

      if (creds.youtube()) {
        ctx.progress(0.3, 'Searching YouTube');
        const ids = new Map<string, { trending: boolean }>();
        const after = new Date(Date.now() - days * 864e5).toISOString();
        for (const query of queries.slice(0, 3)) {
          ctx.check();
          const res = await yt<{ items?: { id?: { videoId?: string } }[] }>('search', { part: 'id', type: 'video', q: query, maxResults: '10', order: 'relevance', publishedAfter: after, regionCode: region }, ctx.signal);
          for (const item of res.items ?? []) if (item.id?.videoId && !ids.has(item.id.videoId)) ids.set(item.id.videoId, { trending: false });
        }
        const categoryId = YT_CATEGORIES[category.toLowerCase()];
        if (categoryId) {
          try {
            const chart = await yt<{ items?: YtVideo[] }>('videos', { part: 'id', chart: 'mostPopular', regionCode: region, videoCategoryId: categoryId, maxResults: '10' }, ctx.signal);
            for (const v of chart.items ?? []) ids.set(v.id, { trending: true });
          } catch {
            limits.push(`YouTube's “most popular” chart was not available for ${category} in ${region}.`);
          }
        } else limits.push('No YouTube category clearly fits this task, so the “most popular” chart was not used.');
        ctx.progress(0.55, 'Reading public metrics');
        const details: YtVideo[] = [];
        const all = [...ids.keys()];
        for (let i = 0; i < all.length; i += 50) {
          const res = await yt<{ items?: YtVideo[] }>('videos', { part: 'snippet,statistics', id: all.slice(i, i + 50).join(',') }, ctx.signal);
          details.push(...(res.items ?? []));
        }
        let judged = new Map<string, { relevance: number; reason: string }>();
        if (providerName() !== 'none' && details.length) {
          ctx.progress(0.7, 'Judging relevance');
          // The judge is not shown view counts: popularity and relevance stay separate signals.
          const out = (await callSkill(
            'discovery-scout',
            { mode: 'judge', instruction, candidates: details.map((v) => ({ id: v.id, title: v.snippet?.title ?? '', description: (v.snippet?.description ?? '').slice(0, 240), creator: v.snippet?.channelTitle ?? '' })) },
            { signal: ctx.signal },
          )) as { judgements?: { id: string; relevance: number; reason: string }[] };
          judged = new Map((out.judgements ?? []).map((j) => [String(j.id), { relevance: Math.max(0, Math.min(1, Number(j.relevance) || 0)), reason: String(j.reason ?? '') }]));
        }
        const num = (s?: string) => (s == null || s === '' ? null : Number(s));
        const rows = details.map((v) => {
          const views = num(v.statistics?.viewCount);
          const likes = num(v.statistics?.likeCount);
          const comments = num(v.statistics?.commentCount);
          const ageDays = v.snippet?.publishedAt ? Math.max(1, (Date.now() - Date.parse(v.snippet.publishedAt)) / 864e5) : null;
          return { v, views, likes, comments, ageDays, perDay: views != null && ageDays ? views / ageDays : null, engagement: views ? ((likes ?? 0) + (comments ?? 0)) / views : null };
        });
        const pViews = percentile(rows.map((r) => r.perDay));
        const pEng = percentile(rows.map((r) => (r.likes == null && r.comments == null ? null : r.engagement)));
        const scored = rows.map((r, n) => {
          const parts = [pViews[n], pEng[n]].filter((p): p is number => p != null);
          const popularity = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
          const j = judged.get(r.v.id);
          return { ...r, popularity, relevance: j?.relevance ?? null, reason: j?.reason ?? '', trending: ids.get(r.v.id)?.trending ?? false };
        });
        // Relevance gates the list: a widely viewed but irrelevant video is dropped, not promoted.
        const kept = scored
          .filter((s) => s.relevance == null || s.relevance >= 0.35)
          .sort((a, b) => (b.relevance ?? 0.5) * 0.6 + (b.popularity ?? 0) * 0.4 - ((a.relevance ?? 0.5) * 0.6 + (a.popularity ?? 0) * 0.4))
          .slice(0, 12);
        for (const s of kept) {
          const missing = [s.likes == null ? 'likes hidden' : '', s.comments == null ? 'comments off' : ''].filter(Boolean).join(', ');
          add({
            platform: 'youtube', url: `https://www.youtube.com/watch?v=${s.v.id}`, title: s.v.snippet?.title ?? 'Untitled', creator: s.v.snippet?.channelTitle ?? '', thumb: s.v.snippet?.thumbnails?.medium?.url ?? '',
            metrics: { views: s.views, likes: s.likes, comments: s.comments, shares: null, ageDays: s.ageDays ? Math.round(s.ageDays) : null },
            reason: [s.reason, s.trending ? `On YouTube's “most popular” chart for ${category} (${region}) when retrieved.` : '', missing ? `Missing: ${missing}.` : ''].filter(Boolean).join(' '),
            scores: { relevance: s.relevance, popularity: s.popularity }, kind: 'verified',
          });
        }
        method = 'YouTube only. Relevance is judged from title and description against your task, without seeing view counts. Popularity is a rank inside this result set (views per day since upload, and likes+comments per view where public). Videos judged irrelevant are dropped regardless of views.';
        scope = `YouTube · region ${region} · uploaded in the last ${days} days · ${details.length} videos compared · retrieved ${retrievedAt.slice(0, 16).replace('T', ' ')} UTC`;
        limits.push('Share counts are not public on YouTube. Popularity ranks are relative to this result set and are not comparable with other platforms.', 'High engagement does not show that any particular creative technique caused it.');
      } else limits.push('No YouTube Data API key is set, so YouTube results are search links without metrics.');

      for (const platform of PLATFORMS) {
        if (platform === 'youtube' && creds.youtube()) continue;
        for (const query of queries.slice(0, 2))
          add({ platform, url: searchLinks(platform, query), title: `Search ${platform === 'youtube' ? 'YouTube' : platform === 'tiktok' ? 'TikTok' : 'Instagram'} for “${query}”`, creator: '', thumb: '', metrics: {}, reason: 'Opens the platform’s own search. Not a verified ranking — find a video there, then paste its URL to acquire it.', scores: { relevance: null, popularity: null }, kind: 'link' });
      }
      limits.push('TikTok and Instagram results are search links: no metrics or trend ranking are available for them in this build.');
      q.update('discovery_runs', discoveryRun.id, { status: 'complete', basis: { method, scope, limits: [...new Set(limits)], queries } });
      touchProject(projectId);
    },
    { onSettled: (status) => status !== 'completed' && q.update('discovery_runs', discoveryRun.id, { status: status === 'stopped' ? 'stopped' : 'failed' }) },
  );
  return { job, run: discoveryRun };
}

function ytdlpError(stderr: string): string {
  const s = stderr.toLowerCase();
  if (/private video|this video is private/.test(s)) return 'This video is private, so it cannot be acquired.';
  if (/sign in|login required|log in|cookies|confirm you.?re not a bot|rate.?limit/.test(s)) return 'The platform requires a signed-in session for this video. This app does not bypass access restrictions.';
  if (/unsupported url/.test(s)) return 'The downloader does not support this site, or the link does not point to a single video.';
  if (/not available|unavailable|removed|404/.test(s)) return 'This video is unavailable — removed, region-restricted, or the link is wrong.';
  if (/unable to download|timed out|network|resolve/.test(s)) return 'The platform could not be reached. Acquisition needs an internet connection.';
  return 'The video could not be acquired from this link.';
}

export function startAcquire(projectId: string, url: string, candidateId?: string): Job {
  projectOf(projectId);
  const platform = platformOf(url);
  // Any web video page may be tried: yt-dlp supports many sites beyond the three Discovery platforms.
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, 'That does not look like a web address.', 'Paste the full link to the video page, starting with https://');
  const t = tools(true);
  if (!t.ytdlp)
    throw new HttpError(424, 'Acquiring videos from a URL needs yt-dlp on this computer.', 'Install it (see README → Setup), then try again. Meanwhile you can save the link as a reference record, or upload the file yourself.');
  if (candidateId) q.update('candidates', candidateId, { status: 'acquiring' });

  return startJob(
    { projectId, type: 'acquire', targetId: candidateId ?? projectId, label: 'Acquiring video from URL', meta: { url } },
    async (ctx) => {
      const base = path.join(paths.tmp, newId('res'));
      let meta: Record<string, unknown> = {};
      try {
        ctx.progress(0.1, 'Reading video details');
        const info = await run(t.ytdlp!, ['--dump-single-json', '--no-playlist', '--no-warnings', url], { signal: ctx.signal });
        meta = JSON.parse(info.stdout) as Record<string, unknown>;
        ctx.progress(0.3, 'Downloading');
        await run(t.ytdlp!, ['--no-playlist', '--no-warnings', '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b', '--merge-output-format', 'mp4', '-o', `${base}.%(ext)s`, url], { signal: ctx.signal });
      } catch (err) {
        ctx.check();
        throw new Error(`${ytdlpError(String((err as Error).message))} Alternative: download it yourself where you have permission and upload the file.`);
      }
      const file = fs.readdirSync(paths.tmp).map((f) => path.join(paths.tmp, f)).find((f) => f.startsWith(`${base}.`));
      if (!file) throw new Error('The download finished but no file was produced.');
      const title = String(meta.title ?? 'Acquired video').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 90).trim();
      const n = (k: string) => (typeof meta[k] === 'number' ? (meta[k] as number) : null);
      const resource = await addResourceFromFile({
        projectId,
        folderId: systemFolder(projectId, 'references').id,
        tmpPath: file,
        name: `${title}${path.extname(file)}`,
        origin: candidateId ? 'discovery' : 'url',
        source: { url, platform, title: String(meta.title ?? ''), creator: String(meta.uploader ?? meta.channel ?? ''), retrievedAt: now(), metrics: { views: n('view_count'), likes: n('like_count'), comments: n('comment_count'), shares: n('repost_count') } },
      });
      if (candidateId) q.update('candidates', candidateId, { status: 'acquired', resourceId: resource.id });
      ctx.setMeta({ resourceId: resource.id });
    },
    { onSettled: (status) => status !== 'completed' && candidateId && q.update('candidates', candidateId, { status: status === 'failed' ? 'failed' : 'candidate' }) },
  );
}

/** A link-only record: clearly not a download, never ready for local analysis. */
export function addLink(projectId: string, url: string): Resource {
  projectOf(projectId);
  try {
    new URL(url);
  } catch {
    throw new HttpError(400, 'That does not look like a web address.');
  }
  const folderId = systemFolder(projectId, 'references').id;
  const resource: Resource = {
    id: newId('res'), projectId, folderId, name: uniqueName('resource', projectId, folderId, url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70)), kind: 'link', mime: '', ext: '', size: null, duration: null, width: null, height: null,
    file: null, origin: 'link', source: { url, platform: platformOf(url), retrievedAt: now(), note: 'External link — not acquired' }, selected: false, productionUse: false, textStatus: 'none', media: {}, createdAt: now(), trashedAt: null, trashBatch: null,
  };
  q.insert('resources', resource);
  return resource;
}

export function discoveryRuns(projectId: string): DiscoveryRun[] {
  const runs = q.all<DiscoveryRun>('SELECT * FROM discovery_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 5', projectId);
  for (const r of runs) r.candidates = q.all<Candidate>('SELECT * FROM candidates WHERE run_id = ? ORDER BY rowid', r.id).sort((a, b) => Number(b.kind === 'verified') - Number(a.kind === 'verified'));
  return runs;
}

export const candidateOf = (id: string) => must(q.byId<Candidate & { projectId: string }>('candidates', id), 'Candidate');
