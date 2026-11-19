import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { Job } from '../shared/types.ts';

/**
 * Test harness: a real server on a random port, an isolated data folder, the
 * synthetic Demo provider, and tiny videos made with ffmpeg. No network, no cost.
 */

// Deliberately inside a dot-directory: serving files from one must work (e.g. ~/.video-anatomy).
export const dataDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'va-test-')), '.data');
fs.mkdirSync(dataDir, { recursive: true });
process.env.VA_DATA_DIR = dataDir;
process.env.VA_PROVIDER = 'mock';
process.env.VA_AUDIO_CHUNK_S = '4';
delete process.env.OPENAI_API_KEY;
delete process.env.YOUTUBE_API_KEY;

let server: Server | null = null;
let base = '';
export const baseUrl = () => base;

export async function startServer() {
  const { createApp } = await import('../server/app.ts');
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  return base;
}

export async function stopServer() {
  const { waitForAllJobs } = await import('../server/jobs.ts');
  await waitForAllJobs();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
  const { closeDb } = await import('../server/db.ts');
  closeDb();
}

/** Simulates closing and reopening the app. */
export async function restartServer() {
  await stopServer();
  return startServer();
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const isForm = body instanceof FormData;
  const res = await fetch(`${base}/api${url}`, {
    method,
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data: data as T };
}

export async function ok<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await api<T>(method, url, body);
  if (res.status >= 400) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(res.data)}`);
  return res.data;
}

export async function download(url: string): Promise<Buffer> {
  const res = await fetch(`${base}/api${url}`);
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function settle(jobId: string): Promise<Job> {
  const { waitForJob } = await import('../server/jobs.ts');
  return waitForJob(jobId);
}

export function makeVideo(name: string, seconds: number, opts: { audio?: boolean; size?: string } = {}) {
  const file = path.join(dataDir, name);
  const args = ['-y', '-f', 'lavfi', '-t', String(seconds), '-i', `testsrc2=s=${opts.size ?? '320x240'}:r=24`];
  if (opts.audio !== false) args.push('-f', 'lavfi', '-t', String(seconds), '-i', 'sine=f=440:r=44100');
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
  if (opts.audio !== false) args.push('-c:a', 'aac', '-shortest');
  args.push(file);
  const out = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(`ffmpeg fixture failed: ${out.stderr.slice(-300)}`);
  return file;
}

export function fileForm(files: { path: string; name?: string; type?: string }[], fields: Record<string, string> = {}, key = 'files') {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  for (const f of files) form.append(key, new Blob([fs.readFileSync(f.path)], { type: f.type ?? 'video/mp4' }), f.name ?? path.basename(f.path));
  return form;
}

export function probeDuration(file: string): number {
  const out = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Number(out.stdout.trim());
}

export function cleanup() {
  fs.rmSync(path.dirname(dataDir), { recursive: true, force: true });
}
