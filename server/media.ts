import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Resource, ResourceKind } from '../shared/types.ts';
import { cacheDir, mediaDir } from './config.ts';
import { HttpError } from './db.ts';

/** Thin, predictable wrappers around ffmpeg / ffprobe / yt-dlp. No model reasoning lives here. */

/** Find a program on PATH ourselves — no dependency on `which`/`where` being present. */
function which(name: string, envVar: string): string | null {
  const override = process.env[envVar];
  if (override && fs.existsSync(override)) return override;
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

let toolCache: { ffmpeg: string | null; ffprobe: string | null; ytdlp: string | null; drawtext: boolean; font: string | null } | null = null;

export function tools(refresh = false) {
  if (toolCache && !refresh) return toolCache;
  const ffmpeg = which('ffmpeg', 'FFMPEG_PATH');
  const ffprobe = which('ffprobe', 'FFPROBE_PATH');
  const ytdlp = which('yt-dlp', 'YTDLP_PATH');
  let drawtext = false;
  if (ffmpeg) {
    const filters = spawnSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' });
    drawtext = /\bdrawtext\b/.test(filters.stdout ?? '');
  }
  const font =
    [
      process.env.VA_FONT_FILE,
      // Prefer fonts that cover Chinese as well as Latin, so on-screen text renders in both.
      '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
      '/System/Library/Fonts/PingFang.ttc',
      '/System/Library/Fonts/Supplemental/Arial.ttf',
      '/System/Library/Fonts/Helvetica.ttc',
      'C:\\Windows\\Fonts\\msyh.ttc',
      'C:\\Windows\\Fonts\\arial.ttf',
      '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
      '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    ].find((f) => f && fs.existsSync(f)) ?? null;
  toolCache = { ffmpeg, ffprobe, ytdlp, drawtext, font };
  return toolCache;
}

export function requireFfmpeg() {
  const t = tools();
  if (!t.ffmpeg || !t.ffprobe)
    throw new HttpError(424, 'ffmpeg is not installed on this computer.', 'Install ffmpeg (see README → Setup), then run `npm run doctor`.');
  return t as { ffmpeg: string; ffprobe: string; ytdlp: string | null; drawtext: boolean; font: string | null };
}

export function run(cmd: string, args: string[], opts: { signal?: AbortSignal; cwd?: string } = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => {
      stderr += d;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    const onAbort = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', reject);
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) return reject(new Error('Stopped'));
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(cmd)} failed: ${stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`));
    });
  });
}

export interface Probe {
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  hasVideo: boolean;
  vcodec?: string;
  acodec?: string;
  format?: string;
}

export async function probe(file: string): Promise<Probe | null> {
  const t = tools();
  if (!t.ffprobe) return null;
  try {
    const { stdout } = await run(t.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
    const data = JSON.parse(stdout) as { format?: { duration?: string; format_name?: string }; streams?: { codec_type: string; codec_name?: string; width?: number; height?: number; duration?: string; disposition?: { attached_pic?: number } }[] };
    const video = data.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const audio = data.streams?.find((s) => s.codec_type === 'audio');
    const duration = Number(data.format?.duration ?? video?.duration ?? audio?.duration);
    return {
      duration: Number.isFinite(duration) ? duration : null,
      width: video?.width ?? null,
      height: video?.height ?? null,
      hasAudio: Boolean(audio),
      hasVideo: Boolean(video),
      vcodec: video?.codec_name,
      acodec: audio?.codec_name,
      format: data.format?.format_name,
    };
  } catch {
    return null;
  }
}

const EXT_KIND: Record<string, ResourceKind> = {
  mp4: 'video', mov: 'video', m4v: 'video', webm: 'video', mkv: 'video', avi: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', flac: 'audio', ogg: 'audio',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image',
  pdf: 'document', docx: 'document', doc: 'document', xlsx: 'document', xls: 'document', csv: 'document', txt: 'document', md: 'document', pptx: 'document',
};

/** File type comes from the file itself — never a guess about its business purpose (PRD M4). */
export function kindOf(name: string, mime = ''): ResourceKind {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (EXT_KIND[ext]) return EXT_KIND[ext];
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('text/')) return 'document';
  return 'other';
}

export const resourcePath = (r: Pick<Resource, 'projectId' | 'file'>) => {
  if (!r.file) throw new HttpError(409, 'This is a link-only record. Nothing has been downloaded for it.', 'Acquire the video or upload the file.');
  return path.join(mediaDir(r.projectId), r.file);
};

const WEB_VCODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
export function browserPlayable(r: Pick<Resource, 'ext' | 'media' | 'kind'>) {
  if (r.kind !== 'video') return true;
  const okContainer = ['mp4', 'm4v', 'webm', 'mov'].includes(r.ext);
  return okContainer && (!r.media.vcodec || WEB_VCODECS.has(r.media.vcodec));
}

function cacheFile(r: Pick<Resource, 'projectId' | 'id'>, name: string) {
  const dir = path.join(cacheDir(r.projectId), r.id);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

const inflight = new Map<string, Promise<string>>();
function once(key: string, fn: () => Promise<string>) {
  let p = inflight.get(key);
  if (!p) {
    p = fn().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** Thumbnail — rebuildable cache. */
export function thumbnail(r: Resource): Promise<string> {
  const out = cacheFile(r, 'thumb.jpg');
  if (fs.existsSync(out)) return Promise.resolve(out);
  return once(out, async () => {
    const t = requireFfmpeg();
    const src = resourcePath(r);
    const seek = r.kind === 'video' ? String(Math.min(1, (r.duration ?? 0) / 4)) : '0';
    await run(t.ffmpeg, ['-y', '-ss', seek, '-i', src, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', out]);
    return out;
  });
}

/** Playback derivative for formats browsers cannot play — rebuildable cache. */
export function playbackProxy(r: Resource): Promise<string> {
  const out = cacheFile(r, 'proxy.mp4');
  if (fs.existsSync(out)) return Promise.resolve(out);
  return once(out, async () => {
    const t = requireFfmpeg();
    const tmp = `${out}.part.mp4`;
    await run(t.ffmpeg, ['-y', '-i', resourcePath(r), '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', tmp]);
    fs.renameSync(tmp, out);
    return out;
  });
}

/** One mono speech-rate audio chunk for transcription. */
export async function audioChunk(r: Resource, idx: number, startS: number, endS: number, signal?: AbortSignal) {
  const out = cacheFile(r, `audio-${String(idx).padStart(3, '0')}.mp3`);
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
  const t = requireFfmpeg();
  const tmp = `${out}.part.mp3`;
  await run(t.ffmpeg, ['-y', '-ss', String(startS), '-t', String(endS - startS), '-i', resourcePath(r), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', tmp], { signal });
  fs.renameSync(tmp, out);
  return out;
}

export async function frameAt(r: Resource, timeS: number, signal?: AbortSignal) {
  const out = cacheFile(r, `frame-${timeS.toFixed(2)}.jpg`);
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
  const t = requireFfmpeg();
  await run(t.ffmpeg, ['-y', '-ss', String(timeS), '-i', resourcePath(r), '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '6', out], { signal });
  return out;
}

/** Mean loudness in dB. Supporting signal only: quiet audio is not proof of "no speech". */
export async function meanVolume(r: Resource, signal?: AbortSignal): Promise<number | null> {
  try {
    const t = requireFfmpeg();
    const { stderr } = await run(t.ffmpeg, ['-hide_banner', '-t', '600', '-i', resourcePath(r), '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { signal });
    const m = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(stderr);
    if (!m) return null;
    return m[1] === '-inf' ? -91 : Number(m[1]);
  } catch {
    return null;
  }
}

export function clearProjectCache(projectId: string) {
  const dir = cacheDir(projectId);
  let bytes = 0;
  const walk = (d: string) => {
    for (const entry of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else bytes += fs.statSync(full).size;
    }
  };
  walk(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  return bytes;
}

export function clearResourceCache(projectId: string, resourceId: string) {
  fs.rmSync(path.join(cacheDir(projectId), resourceId), { recursive: true, force: true });
}
