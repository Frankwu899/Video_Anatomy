import { z } from 'zod';

/**
 * Lenient parsers for model output. A model that returns a number as a string, or
 * omits an optional list, should not cost the user a failed (and paid) request.
 * Anything structurally unusable still fails loudly.
 */

const S = z.preprocess((v) => (v == null ? '' : typeof v === 'string' ? v.trim() : String(v)), z.string());
const N = z.preprocess((v) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}, z.number());
const arr = <T extends z.ZodTypeAny>(item: T) => z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(item));
const NullableN = z.preprocess((v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}, z.number().nullable());

export const IntakeOut = z.object({
  reply: S,
  question: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : null), z.string().nullable()),
  draftReady: z.preprocess((v) => Boolean(v), z.boolean()),
  // Proposals are validated one by one by the caller so a bad one cannot sink the reply.
  proposals: arr(z.unknown()),
  openItems: arr(S),
});

export const ProposalOut = z.object({
  field: S,
  value: S,
  kind: z.preprocess((v) => (v === 'recommendation' ? 'recommendation' : 'stated'), z.enum(['stated', 'recommendation'])),
  source: S,
  rationale: S,
});

export const FramesOut = z.object({
  frames: arr(z.object({ index: N, visual: S, screenText: S })),
});

const CitationOut = z.object({ resourceId: S, startS: N, endS: NullableN, quote: S });

export const AnalysisOut = z.object({
  headline: S,
  references: arr(
    z.object({
      resourceId: S,
      likelyGoal: S,
      coreMessage: S,
      audience: S,
      hook: S,
      cta: S,
      beats: arr(z.object({ label: S, role: S, description: S, startS: N, endS: N })),
    }),
  ),
  insights: arr(
    z.object({
      title: S,
      technique: S,
      function: S,
      example: S,
      adaptation: S,
      basis: z.preprocess((v) => (v === 'observed' || v === 'claim' ? v : 'interpretation'), z.enum(['observed', 'claim', 'interpretation'])),
      citations: arr(CitationOut),
    }),
  ),
  comparison: z.preprocess(
    (v) => (v && typeof v === 'object' ? v : null),
    z.object({ shared: arr(S), differences: arr(S), whenToUse: S }).nullable(),
  ),
  limitations: arr(S),
});

export const TopicsOut = z.object({ topics: arr(z.object({ title: S, topic: S, why: S })) });

export const DirectionOut = z.object({
  usesBeats: arr(S),
  usesTechniques: arr(S),
  title: S,
  premise: S,
  opening: S,
  execution: S,
  borrowedMechanism: S,
  constraints: S,
  assumptions: arr(S),
});
export const DirectionsOut = z.object({ directions: arr(DirectionOut) });

export const ShotOut = z.object({
  id: S,
  startS: N,
  endS: N,
  framing: S,
  visual: S,
  dialogue: S,
  onScreenText: S,
  audio: S,
  notes: S,
});
export const StoryboardOut = z.object({
  brief: z.object({ intent: S, audience: S, format: S, constraints: S, assumptions: arr(S) }),
  shots: arr(ShotOut),
});

export const EdlOut = z.object({
  clips: arr(
    z.object({
      shotId: S,
      assetId: z.preprocess((v) => (typeof v === 'string' && v && v !== 'null' ? v : null), z.string().nullable()),
      inS: N,
      outS: N,
      text: S,
      reason: S,
    }),
  ),
  musicAssetId: z.preprocess((v) => (typeof v === 'string' && v && v !== 'null' ? v : null), z.string().nullable()),
  keepClipAudio: z.preprocess((v) => v !== false, z.boolean()),
  notes: arr(S),
});

export const VideoAnalysisOut = z.object({
  format: z.preprocess((v) => (v === 'short' ? 'short' : 'long'), z.enum(['short', 'long'])),
  structure: arr(z.object({ label: S, role: S, startS: N, endS: N })),
  techniques: arr(z.object({ name: S, whatItDoes: S, startS: N, quote: S })),
  hook: S,
  cta: S,
  limits: arr(S),
});

const BpCitation = z.object({ ref: S, startS: N, quote: S });
export const BlueprintOut = z.object({
  setType: z.preprocess((v) => (v === 'single' || v === 'series' ? v : 'mixed'), z.enum(['single', 'series', 'mixed'])),
  format: z.preprocess((v) => (v === 'short' ? 'short' : 'long'), z.enum(['short', 'long'])),
  summary: S,
  structure: arr(z.object({ label: S, purpose: S, share: NullableN, seconds: NullableN, guidance: S, citations: arr(BpCitation) })),
  techniques: arr(z.object({ name: S, howToUse: S, why: S, citations: arr(BpCitation) })),
  avoid: arr(S),
  options: arr(S),
  limits: S,
});

export const QueriesOut = z.object({ queries: arr(S), category: S });
export const JudgeOut = z.object({ judgements: arr(z.object({ id: S, relevance: N, reason: S })) });

export const SKILL_SCHEMAS = {
  'grill-me-intake': IntakeOut,
  'frame-observation': FramesOut,
  'topic-ideation': TopicsOut,
  'creative-direction': DirectionsOut,
  storyboard: StoryboardOut,
  'editing-agent': EdlOut,
  'discovery-scout': z.unknown(),
  'video-analysis': VideoAnalysisOut,
  'blueprint-synthesis': BlueprintOut,
} as const;

export type SkillName = keyof typeof SKILL_SCHEMAS;
