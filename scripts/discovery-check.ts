import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

/**
 * Real Discover + download check:  npm run check:discovery [-- "what to make" ...]
 *
 * Runs real searches through yt-dlp (YouTube search, TikTok creator pages, Instagram
 * creator pages) and tries real downloads: up to 5 per platform from the results, plus
 * any links in DISCOVERY_URLS (comma-separated). Uses the AI provider for planning if one
 * is configured. Prints what worked and why things did not. Uses a temporary data folder.
 */

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'va-discover-'));
process.env.VA_DATA_DIR = path.join(work, 'data');

const { createApp } = await import('../server/app.ts');
const { waitForJob } = await import('../server/jobs.ts');
const { providerName } = await import('../server/config.ts');
const { tools } = await import('../server/media.ts');

if (!tools(true).ytdlp) {
  console.error('yt-dlp was not found on PATH. Install it (brew install yt-dlp) and run again.');
  process.exit(1);
}

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
const api = async <T = any>(method: string, url: string, body?: unknown): Promise<T> => {
  const res = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${data.error}`);
  return data as T;
};
const fmt = (n: number | null | undefined) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : String(n));

const intents = process.argv.slice(2).length ? process.argv.slice(2) : ['phone unboxing', 'funny cat videos'];
const useLogin = Boolean(process.env.DISCOVERY_BROWSER);
console.log(`yt-dlp ${tools().ytdlp} · AI planner: ${providerName()} · browser login: ${useLogin ? process.env.DISCOVERY_BROWSER : 'off'}\n`);

try {
  const project = await api('POST', '/projects', { name: 'Discovery check' });
  const toDownload: Record<string, string[]> = { youtube: [], tiktok: [], instagram: [] };

  for (const instruction of intents) {
    console.log(`── “${instruction}” ${'─'.repeat(Math.max(0, 56 - instruction.length))}`);
    const started = Date.now();
    const { job } = await api('POST', `/projects/${project.id}/discovery`, { instruction, useLogin, browser: process.env.DISCOVERY_BROWSER });
    const done = await waitForJob(job.id);
    const { runs } = await api('GET', `/projects/${project.id}/discovery`);
    const run = runs[0];
    console.log(`${done.status} in ${((Date.now() - started) / 1000).toFixed(1)} s${done.error ? ` — ${done.error}` : ''}`);
    if (run.basis.plan) {
      console.log(`Searches: ${run.basis.plan.queries.join(' · ')}${run.basis.plan.hashtags.length ? ` · #${run.basis.plan.hashtags.join(' #')}` : ''}`);
      console.log(`Accounts: ${run.basis.plan.creators.map((c: any) => `${c.platform}:${c.handle || c.name}`).join(', ') || '—'}`);
    }
    for (const o of run.basis.platforms ?? []) console.log(`  ${o.platform.padEnd(9)} ${o.status.padEnd(13)} ${o.found} found  ${o.note}`);
    for (const format of ['short', 'long']) {
      const list = run.candidates.filter((c: any) => c.format === format);
      console.log(`  ${format === 'short' ? 'Short-form' : 'Long-form'}: ${list.length}`);
      for (const c of list.slice(0, 6)) console.log(`    ${c.platform.padEnd(9)} ${fmt(c.metrics.views).padStart(6)} views  rel ${c.scores.relevance?.toFixed(2) ?? '—'}  ${c.title.slice(0, 60)} — ${c.creator}`);
    }
    for (const c of run.candidates) if (toDownload[c.platform] && toDownload[c.platform].length < 5) toDownload[c.platform].push(c.url);
    console.log('');
  }

  for (const url of (process.env.DISCOVERY_URLS ?? '').split(',').map((u) => u.trim()).filter(Boolean)) {
    const p = /tiktok\.com/.test(url) ? 'tiktok' : /instagram\.com/.test(url) ? 'instagram' : 'youtube';
    toDownload[p].push(url);
  }

  console.log('── Downloads ─────────────────────────────────────────────');
  for (const [platform, urls] of Object.entries(toDownload)) {
    if (!urls.length) {
      console.log(`  ${platform}: nothing to try (no results and no DISCOVERY_URLS)`);
      continue;
    }
    const started = Date.now();
    const out = await api('POST', `/projects/${project.id}/acquire`, { urls: urls.slice(0, 5), useLogin, browser: process.env.DISCOVERY_BROWSER });
    if (out.job) await waitForJob(out.job.id);
    const rows = await api('GET', `/projects/${project.id}/acquisitions?batch=${out.batchId}`);
    const ok = rows.filter((r: any) => r.status === 'done').length;
    console.log(`  ${platform}: ${ok}/${rows.length} downloaded in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    for (const r of rows) console.log(`    ${r.status.padEnd(7)} ${r.url.slice(0, 70)}${r.error ? `\n            ${r.error}` : ''}`);
  }
} catch (err) {
  console.error(`\nStopped: ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  server.close();
  const { closeDb } = await import('../server/db.ts');
  closeDb();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(process.exitCode ?? 0);
}
