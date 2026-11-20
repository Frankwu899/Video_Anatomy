import { BRIEF_FIELDS } from '../../shared/types.ts';
import { planEdit, reviseEdit, type PlanInput } from './edl.ts';
import type { Transcript } from './llm.ts';
import type { SkillName } from './schemas.ts';

/**
 * Demo provider. Produces clearly synthetic, deterministic output so the whole
 * workflow can be exercised without credentials or cost. It proves the plumbing,
 * not the quality of any real model.
 */

export const mockControls = {
  /** Fail the next N transcription calls (tests: partial recognition + retry). */
  failTranscriptions: 0,
  /** Fail the next N skill calls. */
  failSkills: 0,
  /** Artificial latency so Stop can be exercised. */
  delayMs: 0,
};

const TAG = '(demo)';

async function pause(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('Stopped');
  if (!mockControls.delayMs) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, mockControls.delayMs);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Stopped'));
    }, { once: true });
  });
}

type Any = Record<string, any>;

export async function mockJson(skill: SkillName, input: unknown, signal?: AbortSignal): Promise<unknown> {
  await pause(signal);
  if (mockControls.failSkills > 0) {
    mockControls.failSkills -= 1;
    throw new Error('Simulated provider failure (demo).');
  }
  const i = input as Any;
  switch (skill) {
    case 'grill-me-intake':
      return intake(i);
    case 'frame-observation':
      return {
        frames: (i.frames as Any[]).map((f, n) => ({
          index: f.index,
          visual: `${TAG} Frame at ${Number(f.timeS).toFixed(1)} s — ${['wide establishing view of the scene', 'medium shot of the main subject', 'close-up on the product detail', 'hands demonstrating the action'][n % 4]}.`,
          screenText: n % 3 === 0 ? `${TAG} CAPTION ${f.index + 1}` : '',
        })),
      };
    case 'topic-ideation':
      return {
        topics: Array.from({ length: Math.min(Number(i.count) || 3, 6) }, (_, n) => ({
          title: `${TAG} ${['The 10-second proof', 'Behind the make', 'One question answered', 'Day-in-use', 'Myth versus reality', 'First-time setup'][n]}`,
          topic: `A short video about ${i.context?.product || '[your product]'} built around ${['a single visible demonstration', 'how it is made', 'the question buyers ask most', 'a real day of use', 'a common misconception', 'the first five minutes'][n]}.`,
          why: 'Distinct viewer question from the other topics.',
        })),
      };
    case 'creative-direction':
      return directions(i);
    case 'storyboard':
      return storyboard(i);
    case 'editing-agent':
      return i.current && i.instruction ? reviseEdit(i as PlanInput) : planEdit(i as PlanInput);
    case 'discovery-scout':
      if (i.mode === 'plan' || i.mode === 'queries') {
        const base = String(i.instruction || i.context?.product || 'product video').split(/\s+/).slice(0, 4).join(' ');
        return {
          queries: [`${base}`, `${base} tutorial`, `best ${base}`],
          hashtags: [base.replace(/\s+/g, '').toLowerCase().slice(0, 30)],
          creators: [
            { platform: 'youtube', handle: 'demochannel', name: 'Demo Channel', why: `${TAG} known for ${base}` },
            { platform: 'tiktok', handle: 'democreator', name: 'Demo Creator', why: `${TAG} short-form ${base}` },
            { platform: 'instagram', handle: 'demogram', name: 'Demo Gram', why: `${TAG} reels` },
          ],
        };
      }
      return {
        judgements: (i.candidates as Any[]).map((c) => ({
          id: c.id,
          // Deterministic: titles containing "off-topic" are judged irrelevant.
          relevance: /off-topic/i.test(String(c.title)) ? 0.1 : 0.8,
          reason: `${TAG} Shows a format relevant to the task.`,
        })),
      };
    case 'video-analysis':
      return videoAnalysis(i);
    case 'blueprint-synthesis':
      return blueprint(i);
  }
}

function videoAnalysis(i: Any) {
  const d = Number(i.durationS) || 20;
  const ev = (i.evidence as Any[]) ?? [];
  const at = (f: number) => ev[Math.min(ev.length - 1, Math.floor(ev.length * f))] ?? { t: d * f, text: '' };
  const cuts = [0, d * 0.15, d * 0.5, d * 0.85, d];
  return {
    format: i.format ?? (d <= 90 ? 'short' : 'long'),
    structure: ['Hook', 'Setup', 'Demonstration', 'Close'].map((label, n) => ({ label, role: `${TAG} ${label.toLowerCase()} beat`, startS: cuts[n], endS: cuts[n + 1] })),
    techniques: [
      { name: 'Result first', whatItDoes: `${TAG} Shows the outcome before explaining it.`, startS: at(0).t, quote: at(0).text },
      { name: 'One clear proof', whatItDoes: `${TAG} Stays on a single demonstration.`, startS: at(0.5).t, quote: at(0.5).text },
    ],
    hook: `${TAG} Opens on the result.`,
    cta: ev.length ? `${TAG} Ends with a direct prompt.` : 'none',
    limits: ev.length ? [] : ['No recognised evidence'],
  };
}

function blueprint(i: Any) {
  const refs = (i.references as Any[]) ?? [];
  const setType = refs.length === 1 ? 'single' : i.hint?.sameCreator ? 'series' : 'mixed';
  const cite = (r: Any, n: number) => {
    const t = r.analysis?.techniques?.[n] ?? r.analysis?.techniques?.[0];
    return t ? [{ ref: r.key, startS: t.startS, quote: t.quote }] : [];
  };
  return {
    setType,
    format: refs[0]?.format ?? 'short',
    summary: `${TAG} ${setType === 'single' ? 'One reference' : `${refs.length} references`} that lead with the result and prove it once.`,
    structure: [
      { label: 'Hook', purpose: 'Earn the first seconds', share: 15, guidance: `${TAG} Open on the result.`, citations: refs.flatMap((r) => cite(r, 0)) },
      { label: 'Proof', purpose: 'Show it working', share: 60, guidance: `${TAG} One continuous demonstration.`, citations: refs.slice(0, 1).flatMap((r) => cite(r, 1)) },
      { label: 'Close', purpose: 'Land the next step', share: 25, guidance: `${TAG} End on the call to action.`, citations: [] },
    ],
    techniques: [
      { name: 'Result first', howToUse: `${TAG} Show your outcome in the first shot.`, why: 'Makes the stake clear at once.', citations: refs.flatMap((r) => cite(r, 0)) },
      { name: 'One clear proof', howToUse: `${TAG} Pick one demonstration you can film cleanly.`, why: 'Keeps a short video memorable.', citations: refs.slice(0, 1).flatMap((r) => cite(r, 1)) },
      { name: 'Text carries the claim', howToUse: `${TAG} Put the headline on screen.`, why: 'Works with sound off.', citations: [] },
    ],
    avoid: [`${TAG} Listing several features.`],
    options: setType === 'mixed' ? [`${TAG} Open on the result (A) or on the problem (B).`] : [],
    limits: '',
  };
}

function intake(i: Any) {
  const text = String(i.userMessage ?? '');
  const material = [text, ...((i.attachments as Any[]) ?? []).map((a) => String(a.text ?? ''))].join('\n');
  const adopted = (i.adopted ?? {}) as Record<string, string>;
  const proposals: Any[] = [];
  const seen = new Set<string>();
  for (const line of material.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z &/]+?)\s*[:：]\s*(.+)$/.exec(line);
    if (!m) continue;
    const label = m[1].trim().toLowerCase();
    const def = BRIEF_FIELDS.find((f) => f.key.toLowerCase() === label || f.label.toLowerCase() === label || f.label.toLowerCase().startsWith(label));
    if (!def || seen.has(def.key) || adopted[def.key] === m[2].trim()) continue;
    seen.add(def.key);
    proposals.push({ field: def.key, value: m[2].trim(), kind: 'stated', source: text.includes(line.trim()) ? 'Your message' : 'Attachment', rationale: '' });
  }
  if (!proposals.length && text.trim().length > 12 && !adopted.objective)
    proposals.push({ field: 'objective', value: text.trim().slice(0, 240), kind: 'stated', source: 'Your message', rationale: '' });
  const known = new Set([...Object.keys(adopted), ...proposals.map((p) => p.field)]);
  if (!known.has('format'))
    proposals.push({ field: 'format', value: '30 seconds, 9:16 vertical', kind: 'recommendation', source: 'Assistant suggestion', rationale: 'A common short-form default; change it if the platform differs.' });
  const missing = ['objective', 'platform', 'targetAudience', 'cta'].filter((k) => !known.has(k));
  const labelOf = (k: string) => BRIEF_FIELDS.find((f) => f.key === k)!.label;
  const canAsk = (i.budget?.remaining ?? 0) > 0 || i.deeper;
  const wantsToContinue = /\b(continue|go ahead|proceed|skip|just draft)\b/i.test(text);
  const ask = canAsk && !wantsToContinue && missing.length > 0;
  const question = ask
    ? missing[0] === 'objective'
      ? 'What should this video achieve — awareness, consideration, or a direct response? I would default to consideration with a clear product demonstration.'
      : `What is the ${labelOf(missing[0]).toLowerCase()}? If you have no preference I will leave it open and keep the plan generic there.`
    : null;
  return {
    reply: `${TAG} I read your ${i.attachments?.length ? 'message and attachments' : 'message'} and drafted ${proposals.length} Brief ${proposals.length === 1 ? 'entry' : 'entries'} for you to review.${question ? '' : ' The draft is ready — adopt what is right and continue.'}`,
    question,
    draftReady: !question,
    proposals,
    openItems: missing.slice(question ? 1 : 0).map((k) => `${labelOf(k)} not decided`),
  };
}

function directions(i: Any) {
  const product = i.context?.product || '[your product]';
  const generic = !i.context || !Object.keys(i.context).length;
  const assumptions = generic ? ['No Brief adopted — this direction is generic.', 'Assumes one benefit you can demonstrate on camera.'] : [];
  if (i.mode === 'refine') {
    const cur = i.current as Any;
    return { directions: [{ ...cur, premise: `${cur.premise} ${TAG} Refined: ${String(i.instruction ?? '').slice(0, 120)}`.trim() }] };
  }
  const bp = i.blueprint as Any | null;
  const beats = (bp?.structure ?? []).map((b: Any) => b.label);
  const techs = (bp?.techniques ?? []).map((t: Any) => t.name);
  const borrowed = techs[0] ? `Uses “${techs[0]}” from the blueprint, moved to your own setting.` : 'None — original approach';
  return {
    directions: [
      { title: `${TAG} Show, then tell`, premise: `Open on ${product} already working; explain only after the viewer has seen it.`, opening: 'A single uninterrupted close-up of the result.', execution: 'Pull back to reveal the setup, add one line of voice-over, end on the product and the call to action.', borrowedMechanism: borrowed, constraints: 'Needs one clean, repeatable demonstration.', assumptions, usesBeats: beats, usesTechniques: techs.slice(0, 2) },
      { title: `${TAG} The sceptic's test`, premise: `A doubtful user sets a test for ${product} and we watch it pass in real time.`, opening: 'A person states the doubt straight to camera.', execution: 'The test runs without cuts, the reaction is the payoff, the call to action follows.', borrowedMechanism: techs[1] ? `Uses “${techs[1]}” as a single continuous test.` : 'None — original approach', constraints: 'Needs on-camera talent and a test that is honest to film.', assumptions, usesBeats: beats.slice(0, 2), usesTechniques: techs.slice(1, 3).concat(['Not in blueprint']) },
    ].slice(0, Number(i.count) || 2),
  };
}

function storyboard(i: Any) {
  const total = Number(i.targetDurationS) || 30;
  const locked = ((i.lockedShots as Any[]) ?? []).map((s) => ({ ...s }));
  const count = Math.max(4, Math.min(8, Math.round(total / 5)));
  const len = total / count;
  const templates = [
    ['Close-up, static', 'The result, already in place.', 'No dialogue', 'See it first', 'Ambient sound only'],
    ['Medium, slow push-in', 'The person reacts and turns to camera.', 'Here is what changed.', '', 'Music enters, light pulse'],
    ['Overhead, locked', 'Hands set up the demonstration.', 'One step — that is all it takes.', 'One step', 'Music continues'],
    ['Close-up, handheld', 'The demonstration runs without a cut.', 'No dialogue', '', 'Natural sound up'],
    ['Wide, static', 'The finished result in its setting.', 'That is the whole idea.', '', 'Music lifts'],
    ['Product shot, centred', 'Product and call to action.', 'Try it yourself.', 'Try it today', 'Music resolves'],
  ];
  const shots = Array.from({ length: count }, (_, n) => {
    const id = `S${String(n + 1).padStart(2, '0')}`;
    const keep = locked.find((s) => s.id === id);
    const t = templates[Math.min(n, templates.length - 1)];
    const base = { id, startS: Math.round(n * len * 10) / 10, endS: Math.round((n + 1) * len * 10) / 10 };
    return keep ? { ...keep, ...base } : { ...base, framing: t[0], visual: `${TAG} ${t[1]}`, dialogue: t[2], onScreenText: t[3], audio: t[4], notes: n === 0 ? 'Confirm the demonstration is repeatable before the shoot.' : '' };
  });
  const generic = !i.context || !Object.keys(i.context).length;
  return {
    brief: {
      intent: `${TAG} ${i.direction?.premise ?? 'Demonstrate the idea in one continuous proof.'}`,
      audience: i.context?.targetAudience || i.context?.audienceGeneral || 'Not specified',
      format: `${total} s, ${i.aspect}, ${i.context?.platform || 'platform not specified'}`,
      constraints: i.direction?.constraints || 'None recorded',
      assumptions: generic ? ['Generic plan — no brand or product context adopted.'] : [],
    },
    shots,
  };
}

export async function mockTranscribe(_file: string, durationS: number, signal?: AbortSignal): Promise<Transcript> {
  await pause(signal);
  if (mockControls.failTranscriptions > 0) {
    mockControls.failTranscriptions -= 1;
    throw new Error('Simulated transcription failure (demo).');
  }
  const lines = ['Here is the result before anything else.', 'Most people expect this to be complicated.', 'It takes a single step.', 'Watch it happen without a cut.', 'That is all there is to it.', 'Try it yourself today.'];
  const step = Math.max(2, Math.min(6, durationS / 4));
  const segments = [];
  for (let t = 0, n = 0; t + 1 < durationS; t += step, n++) segments.push({ start: t, end: Math.min(durationS, t + step - 0.3), text: `${TAG} ${lines[n % lines.length]}` });
  return { segments, text: segments.map((s) => s.text).join(' '), language: 'en', timing: 'provider' };
}
