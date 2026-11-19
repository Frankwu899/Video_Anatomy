import fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';
import type { z } from 'zod';
import { creds, models, paths, providerName } from '../config.ts';
import { HttpError } from '../db.ts';
import { mockJson, mockTranscribe } from './mock.ts';
import { SKILL_SCHEMAS, type SkillName } from './schemas.ts';

/**
 * The only place model calls are made. One skill = one system instruction
 * (skills/<name>/SKILL.md) + one JSON input + one validated JSON output.
 */

export interface Usage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  audioSeconds: number;
  ms: number;
  provider: string;
  model: string;
}

export interface CallOptions {
  signal?: AbortSignal;
  images?: string[];
  onUsage?: (u: Partial<Usage>) => void;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface Transcript {
  segments: TranscriptSegment[];
  text: string;
  language?: string;
  /** provider = real segment timestamps; none = text only, timing must be estimated. */
  timing: 'provider' | 'none';
}

const skillCache = new Map<string, string>();
export function loadSkill(name: SkillName): string {
  let text = skillCache.get(name);
  if (!text) {
    const raw = fs.readFileSync(path.join(paths.skills, name, 'SKILL.md'), 'utf8');
    text = raw.replace(/^---[\s\S]*?---\s*/, '').trim();
    skillCache.set(name, text);
  }
  return text;
}

export function requireProvider() {
  const provider = providerName();
  if (provider === 'none')
    throw new HttpError(
      424,
      'No AI provider is configured.',
      'Add an OpenAI API key in Settings, or turn on Demo mode to try the workflow with synthetic results.',
    );
  return provider;
}

function client() {
  return new OpenAI({ apiKey: creds.openai(), maxRetries: 1, timeout: 180_000 });
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('The model returned something that is not valid JSON. Nothing was saved; you can retry.');
  }
}

export async function callSkill<K extends SkillName>(skill: K, input: unknown, opts: CallOptions = {}): Promise<z.infer<(typeof SKILL_SCHEMAS)[K]>> {
  const provider = requireProvider();
  const started = Date.now();
  let raw: unknown;
  let model = 'mock';
  if (provider === 'mock') {
    raw = await mockJson(skill, input, opts.signal);
    opts.onUsage?.({ calls: 1, provider, model, ms: Date.now() - started });
  } else {
    model = opts.images?.length ? models().vision : models().text;
    const content: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [{ type: 'text', text: JSON.stringify({ input }) }];
    for (const image of opts.images ?? []) {
      const b64 = fs.readFileSync(image).toString('base64');
      content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}`, detail: 'low' } });
    }
    const res = await client().chat.completions.create(
      {
        model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `${loadSkill(skill)}\n\nThe user message is a JSON object with one key, "input". Respond with a single JSON object and nothing else.` },
          { role: 'user', content },
        ],
      },
      { signal: opts.signal },
    );
    const text = res.choices[0]?.message?.content ?? '';
    if (!text) throw new Error('The model returned an empty reply. Nothing was saved; you can retry.');
    raw = extractJson(text);
    opts.onUsage?.({
      calls: 1,
      provider,
      model,
      ms: Date.now() - started,
      inputTokens: res.usage?.prompt_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
    });
  }
  const parsed = SKILL_SCHEMAS[skill].safeParse(raw);
  if (!parsed.success) throw new Error('The model reply did not have the expected shape. Nothing was saved; you can retry.');
  return parsed.data as z.infer<(typeof SKILL_SCHEMAS)[K]>;
}

export async function transcribe(file: string, durationS: number, opts: CallOptions = {}): Promise<Transcript> {
  const provider = requireProvider();
  const started = Date.now();
  if (provider === 'mock') {
    const out = await mockTranscribe(file, durationS, opts.signal);
    opts.onUsage?.({ calls: 1, provider, model: 'mock', audioSeconds: durationS, ms: Date.now() - started });
    return out;
  }
  const model = models().transcribe;
  const supportsSegments = model === 'whisper-1';
  const res = (await client().audio.transcriptions.create(
    supportsSegments
      ? { file: fs.createReadStream(file), model, response_format: 'verbose_json', timestamp_granularities: ['segment'] }
      : { file: fs.createReadStream(file), model, response_format: 'json' },
    { signal: opts.signal },
  )) as { text?: string; language?: string; segments?: { start: number; end: number; text: string }[] };
  opts.onUsage?.({ calls: 1, provider, model, audioSeconds: durationS, ms: Date.now() - started });
  const segments = (res.segments ?? [])
    .map((s) => ({ start: Number(s.start), end: Number(s.end), text: String(s.text ?? '').trim() }))
    .filter((s) => s.text && Number.isFinite(s.start));
  return { segments, text: (res.text ?? '').trim(), language: res.language, timing: segments.length ? 'provider' : 'none' };
}

/** Cheap credential + model check for Settings. Lists nothing, generates nothing. */
export async function testOpenAI(): Promise<{ ok: boolean; message: string }> {
  if (!creds.openai()) return { ok: false, message: 'No OpenAI key is set.' };
  const wanted = [...new Set(Object.values(models()))];
  try {
    const missing: string[] = [];
    for (const id of wanted) {
      try {
        await client().models.retrieve(id);
      } catch (err) {
        if ((err as { status?: number }).status === 404) missing.push(id);
        else throw err;
      }
    }
    if (missing.length) return { ok: false, message: `Key works, but these models are not available to it: ${missing.join(', ')}. Change them in Settings.` };
    return { ok: true, message: `Key works. Models available: ${wanted.join(', ')}.` };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 401) return { ok: false, message: 'OpenAI rejected this key.' };
    return { ok: false, message: 'Could not reach OpenAI. Check your internet connection.' };
  }
}

export function mergeUsage(into: Partial<Usage>, add: Partial<Usage>): Partial<Usage> {
  return {
    provider: add.provider ?? into.provider,
    model: add.model ?? into.model,
    calls: (into.calls ?? 0) + (add.calls ?? 0),
    inputTokens: (into.inputTokens ?? 0) + (add.inputTokens ?? 0),
    outputTokens: (into.outputTokens ?? 0) + (add.outputTokens ?? 0),
    audioSeconds: (into.audioSeconds ?? 0) + (add.audioSeconds ?? 0),
    ms: (into.ms ?? 0) + (add.ms ?? 0),
  };
}
