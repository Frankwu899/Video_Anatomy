/**
 * Types shared by the local server and the web client.
 * These mirror the product concepts in docs/PRD.md §6 — they are deliberately
 * few, and each one is something the user can name.
 */

export type ID = string;

// ---------- Brief ----------

export type BriefGroup = 'context' | 'assignment';

export interface BriefFieldDef {
  key: string;
  label: string;
  group: BriefGroup;
  hint: string;
}

/**
 * `context` is reusable brand/product knowledge. `assignment` belongs to one
 * project and is never copied by context-only reuse (PRD M1).
 */
export const BRIEF_FIELDS: BriefFieldDef[] = [
  { key: 'brand', label: 'Brand', group: 'context', hint: 'Who is speaking' },
  { key: 'product', label: 'Product / service', group: 'context', hint: 'What the video is about' },
  { key: 'productFacts', label: 'Product facts', group: 'context', hint: 'Facts you can stand behind' },
  { key: 'audienceGeneral', label: 'Core audience', group: 'context', hint: 'Who the brand usually talks to' },
  { key: 'voice', label: 'Voice & tone', group: 'context', hint: 'How the brand sounds' },
  { key: 'standingConstraints', label: 'Standing constraints', group: 'context', hint: 'Rules that apply to every video' },
  { key: 'objective', label: 'Objective', group: 'assignment', hint: 'What this video must achieve' },
  { key: 'targetAudience', label: 'Audience for this video', group: 'assignment', hint: 'Who this piece is for' },
  { key: 'platform', label: 'Platform', group: 'assignment', hint: 'Where it will run' },
  { key: 'format', label: 'Format & duration', group: 'assignment', hint: 'Length, aspect ratio' },
  { key: 'keyMessage', label: 'Key message', group: 'assignment', hint: 'The one thing to land' },
  { key: 'cta', label: 'Call to action', group: 'assignment', hint: 'What viewers should do' },
  { key: 'claims', label: 'Claims permitted', group: 'assignment', hint: 'Claims you allow — permission is not verification' },
  { key: 'constraints', label: 'Constraints for this video', group: 'assignment', hint: 'Budget, talent, location, must-haves' },
  { key: 'timing', label: 'Dates', group: 'assignment', hint: 'Deadline, flight dates' },
];

export interface BriefValue {
  value: string;
  /** Where the adopted value came from, in user terms. */
  source: string;
  adoptedAt: string;
  /** Set when the value arrived by context reuse and has not been reviewed yet. */
  copiedFrom?: string;
}

export interface Brief {
  fields: Record<string, BriefValue>;
  /** Last time an adopted value changed; newer than a plan ⇒ that plan is flagged for review. */
  changedAt?: string;
}

export interface Proposal {
  id: ID;
  projectId: ID;
  messageId: ID | null;
  field: string;
  value: string;
  /** `stated` = taken from what the user supplied; `recommendation` = the assistant's suggestion. */
  kind: 'stated' | 'recommendation';
  source: string;
  rationale: string;
  createdAt: string;
}

export interface Attachment {
  resourceId: ID;
  name: string;
  /** read = text was extracted; stored = kept in the library but not readable. */
  textStatus: 'read' | 'stored' | 'empty';
  note?: string;
}

export interface Message {
  id: ID;
  projectId: ID;
  role: 'user' | 'assistant';
  content: string;
  attachments: Attachment[];
  status: 'complete' | 'pending' | 'stopped' | 'failed' | 'interrupted';
  replyTo: ID | null;
  meta: { error?: string; openItems?: string[]; question?: string | null; draftReady?: boolean };
  createdAt: string;
}

// ---------- Projects ----------

export interface Project {
  id: ID;
  name: string;
  note: string;
  brief: Brief;
  origin: { kind: 'blank' | 'context' | 'duplicate' | 'import'; fromName?: string; at?: string };
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
}

// ---------- Library ----------

export type ResourceKind = 'video' | 'audio' | 'image' | 'document' | 'link' | 'other';

export interface Folder {
  id: ID;
  projectId: ID;
  parentId: ID | null;
  name: string;
  systemKey: 'inbox' | 'references' | 'documents' | 'production' | null;
  createdAt: string;
  trashedAt: string | null;
  trashBatch: string | null;
}

export interface SourceInfo {
  url?: string;
  platform?: string;
  creator?: string;
  title?: string;
  description?: string;
  /** YYYY-MM-DD when the platform provided it. */
  uploadDate?: string;
  thumbnailUrl?: string;
  retrievedAt?: string;
  metrics?: Record<string, number | null>;
  note?: string;
  /** For generated / assembled material. */
  videoId?: ID;
  storyboardVersionId?: ID;
  shotId?: string;
  label?: string;
}

export interface Resource {
  id: ID;
  projectId: ID;
  folderId: ID | null;
  name: string;
  kind: ResourceKind;
  mime: string;
  ext: string;
  size: number | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  /** Relative stored file name; null for link-only records. */
  file: string | null;
  origin: 'upload' | 'url' | 'discovery' | 'generated' | 'draft' | 'link';
  source: SourceInfo;
  /** Chosen as creative evidence for analysis. Independent of folder. */
  selected: boolean;
  /** Eligible footage for the editing agent. A reference is never eligible by default. */
  productionUse: boolean;
  textStatus: 'none' | 'read' | 'stored' | 'empty';
  media: { hasAudio?: boolean; hasVideo?: boolean; vcodec?: string; acodec?: string; playable?: boolean };
  createdAt: string;
  trashedAt: string | null;
  trashBatch: string | null;
}

// ---------- Recognition & evidence ----------

export type Track = 'speech' | 'screen_text' | 'visual';

export interface RecTask {
  id: ID;
  resourceId: ID;
  /** speech = one audio chunk; visual = one batch of sampled frames. */
  track: 'speech' | 'visual';
  idx: number;
  startS: number;
  endS: number;
  status: 'queued' | 'processing' | 'done' | 'failed' | 'stopped' | 'interrupted';
  error: string | null;
  meta: { empty?: boolean; frames?: number[]; language?: string };
  updatedAt: string;
}

export interface Evidence {
  id: ID;
  resourceId: ID;
  taskId: ID | null;
  track: Track;
  startS: number;
  /** null = a point sample (one frame), not a continuous interval. */
  endS: number | null;
  text: string;
  /** Original recognition text, kept when the user corrects it. */
  originalText: string | null;
  /** provider = timing reported by the recogniser (segment level); sampled = a frame sample; approximate = estimated. */
  timing: 'provider' | 'approximate' | 'sampled';
  editedAt: string | null;
}

export type CoverageState =
  | 'not_run'
  | 'processing'
  | 'complete'
  | 'partial'
  | 'failed'
  | 'no_audio_track'
  | 'no_speech_returned';

export interface TrackCoverage {
  state: CoverageState;
  done: number;
  total: number;
  /** Time ranges that still need work. */
  missing: { startS: number; endS: number; reason: string }[];
  note?: string;
}

export interface Coverage {
  speech: TrackCoverage;
  visual: TrackCoverage;
}

// ---------- Analysis ----------

export type Basis = 'observed' | 'claim' | 'interpretation';

export interface Citation {
  resourceId: ID;
  resourceName: string;
  startS: number;
  endS: number | null;
  /** The wording the analysis relied on, captured at analysis time. */
  quote: string;
  /** true when an evidence item exists at that moment in the source. */
  supported: boolean;
}

export interface Beat {
  id: string;
  label: string;
  role: string;
  description: string;
  startS: number;
  endS: number;
}

export interface Insight {
  id: string;
  title: string;
  technique: string;
  function: string;
  example: string;
  adaptation: string;
  basis: Basis;
  citations: Citation[];
}

export interface ReferenceReading {
  resourceId: ID;
  resourceName: string;
  likelyGoal: string;
  coreMessage: string;
  audience: string;
  hook: string;
  cta: string;
  beats: Beat[];
}

export interface AnalysisResult {
  headline: string;
  references: ReferenceReading[];
  insights: Insight[];
  comparison: { shared: string[]; differences: string[]; whenToUse: string } | null;
  limitations: string[];
}

export interface Analysis {
  id: ID;
  projectId: ID;
  resourceIds: ID[];
  instruction: string;
  status: 'processing' | 'complete' | 'failed' | 'stopped' | 'interrupted';
  error: string | null;
  result: AnalysisResult | null;
  createdAt: string;
}

// ---------- Planning ----------

export interface Series {
  id: ID;
  projectId: ID;
  name: string;
  premise: string;
  createdAt: string;
  trashedAt: string | null;
}

export interface DirectionContent {
  title: string;
  premise: string;
  opening: string;
  execution: string;
  borrowedMechanism: string;
  constraints: string;
  /** Things the direction assumes because the Brief does not say. */
  assumptions: string[];
  /** Blueprint beats and techniques this direction uses, by name. */
  usesBeats?: string[];
  usesTechniques?: string[];
}

export interface Direction {
  id: ID;
  videoId: ID;
  /** Versions of the same direction share a lineage. */
  lineageId: ID;
  version: number;
  origin: 'ai' | 'user';
  content: DirectionContent;
  approvedAt: string | null;
  archived: boolean;
  createdAt: string;
}

export interface Shot {
  id: string;
  /** Planned position in the NEW video, seconds. Never a reference timestamp. */
  startS: number;
  endS: number;
  framing: string;
  visual: string;
  dialogue: string;
  onScreenText: string;
  audio: string;
  notes: string;
  /** true once the user has changed this row; regeneration keeps it. */
  edited?: boolean;
}

export interface ProductionBrief {
  intent: string;
  audience: string;
  format: string;
  constraints: string;
  /** Labelled gaps: what this plan assumes. Empty for a fully tailored plan. */
  assumptions: string[];
}

export interface Storyboard {
  brief: ProductionBrief;
  shots: Shot[];
  /** generic = reference-led, not tailored to confirmed brand context. */
  mode: 'generic' | 'tailored';
  aspect: '9:16' | '16:9' | '1:1';
  directionId: ID | null;
  updatedAt: string;
}

export interface StoryboardVersion {
  id: ID;
  videoId: ID;
  directionId: ID | null;
  version: number;
  label: string;
  storyboard: Storyboard;
  createdAt: string;
}

export interface Video {
  id: ID;
  projectId: ID;
  seriesId: ID | null;
  title: string;
  topic: string;
  approvedDirectionId: ID | null;
  /** The Insights blueprint this video is planned from, if any. */
  blueprintId: ID | null;
  storyboard: Storyboard | null;
  /** Working copy differs from the latest saved version. */
  storyboardDirty: boolean;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
}

// ---------- AI production ----------

export interface Generation {
  id: ID;
  projectId: ID;
  videoId: ID;
  storyboardVersionId: ID;
  shotId: string;
  provider: string;
  model: string;
  prompt: string;
  params: Record<string, unknown>;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'stopped' | 'interrupted';
  providerRequestId: string | null;
  error: string | null;
  resourceId: ID | null;
  createdAt: string;
}

export interface EdlClip {
  shotId: string;
  /** null = no eligible asset; a labelled slate is rendered instead. */
  assetId: ID | null;
  inS: number;
  outS: number;
  text: string;
  reason: string;
}

export interface Edl {
  aspect: '9:16' | '16:9' | '1:1';
  clips: EdlClip[];
  musicAssetId: ID | null;
  keepClipAudio: boolean;
}

export interface Draft {
  id: ID;
  projectId: ID;
  videoId: ID;
  storyboardVersionId: ID;
  version: number;
  instruction: string;
  edl: Edl | null;
  /** What the editing agent could not do, in plain language. */
  notes: string[];
  status: 'processing' | 'completed' | 'failed' | 'stopped' | 'interrupted';
  error: string | null;
  resourceId: ID | null;
  parentId: ID | null;
  createdAt: string;
}

// ---------- Discovery ----------

/** short = vertical or 90 s and under. Their structures differ, so they are never mixed. */
export type VideoFormat = 'short' | 'long';
export type DiscoveryPlatform = 'youtube' | 'tiktok' | 'instagram';

export interface Candidate {
  id: ID;
  runId: ID;
  platform: DiscoveryPlatform | 'other';
  url: string;
  title: string;
  creator: string;
  thumb: string;
  metrics: Record<string, number | null>;
  retrievedAt: string;
  reason: string;
  scores: { relevance: number | null; popularity: number | null };
  /** verified = a real video with platform metrics; link = an old-style search link (v0.1 runs only). */
  kind: 'verified' | 'link';
  status: 'candidate' | 'acquiring' | 'acquired' | 'failed';
  resourceId: ID | null;
  format: VideoFormat | null;
  meta: { description?: string; durationS?: number | null; uploadDate?: string | null; via?: string };
}

export interface PlatformOutcome {
  platform: DiscoveryPlatform;
  status: 'ok' | 'no_results' | 'blocked' | 'not_requested';
  found: number;
  note: string;
}

export interface DiscoveryPlan {
  queries: string[];
  hashtags: string[];
  /** Creators known for this genre. `suggested` = the assistant's suggestion, not a verified ranking. */
  creators: { platform: DiscoveryPlatform; handle: string; name: string; why: string; suggested: boolean }[];
}

export interface DiscoveryRun {
  id: ID;
  projectId: ID;
  instruction: string;
  basis: { method: string; scope: string; limits: string[]; queries: string[]; plan?: DiscoveryPlan; platforms?: PlatformOutcome[]; formats?: VideoFormat[] };
  status: 'processing' | 'complete' | 'failed' | 'stopped' | 'interrupted';
  createdAt: string;
  candidates?: Candidate[];
}

/** One URL in a bulk download. */
export interface Acquisition {
  id: ID;
  projectId: ID;
  batchId: ID;
  url: string;
  platform: string;
  status: 'queued' | 'downloading' | 'done' | 'failed' | 'stopped';
  error: string | null;
  note: string | null;
  title: string;
  resourceId: ID | null;
  candidateId: ID | null;
  useLogin: boolean;
  browser: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------- Per-video analysis & blueprint ----------

export interface VideoAnalysisResult {
  format: VideoFormat;
  structure: { label: string; role: string; startS: number; endS: number }[];
  techniques: { name: string; whatItDoes: string; startS: number; quote: string; supported: boolean }[];
  hook: string;
  cta: string;
  limits: string[];
}

export interface VideoAnalysis {
  id: ID;
  projectId: ID;
  resourceId: ID;
  version: number;
  status: 'processing' | 'complete' | 'failed' | 'stopped' | 'interrupted';
  error: string | null;
  result: VideoAnalysisResult | null;
  evidenceFingerprint: string;
  createdAt: string;
}

export interface BlueprintCitation {
  ref: string;
  resourceId: ID;
  startS: number;
  quote: string;
  supported: boolean;
}

export interface BlueprintResult {
  setType: 'single' | 'series' | 'mixed';
  format: VideoFormat;
  summary: string;
  refs: { key: string; resourceId: ID; name: string; creator: string }[];
  structure: { label: string; purpose: string; share: number | null; seconds: number | null; guidance: string; citations: BlueprintCitation[] }[];
  techniques: { name: string; howToUse: string; why: string; citations: BlueprintCitation[] }[];
  avoid: string[];
  options: string[];
  limits: string;
}

export interface Blueprint {
  id: ID;
  projectId: ID;
  resourceIds: ID[];
  instruction: string;
  status: 'processing' | 'complete' | 'failed' | 'stopped' | 'interrupted';
  error: string | null;
  result: BlueprintResult | null;
  createdAt: string;
}

// ---------- Jobs & system ----------

export type JobStatus = 'queued' | 'processing' | 'partial' | 'completed' | 'failed' | 'stopped' | 'interrupted';

export interface Job {
  id: ID;
  projectId: ID | null;
  type: string;
  targetId: ID | null;
  label: string;
  status: JobStatus;
  progress: number;
  message: string;
  error: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface SystemStatus {
  version: string;
  provider: 'openai' | 'mock' | 'none';
  keys: { openai: boolean; higgsfield: boolean; youtube: boolean };
  models: { text: string; vision: string; transcribe: string };
  demoMode: boolean;
  tools: { ffmpeg: string | null; ffprobe: string | null; ytdlp: string | null; drawtext: boolean };
  dataDir: string;
  limits: { maxUploadMb: number; audioChunkS: number; maxFrames: number };
}

export interface TrashImpact {
  title: string;
  lines: string[];
  permanentLines: string[];
}

export const fmtTime = (s: number | null | undefined): string => {
  if (s == null || !Number.isFinite(s)) return '—';
  const t = Math.max(0, s);
  const m = Math.floor(t / 60);
  const sec = Math.floor(t % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
};

/** short = vertical or 90 s and under. The one rule used everywhere. */
export function formatOf(platform: string | undefined, url: string | undefined, durationS: number | null | undefined, width?: number | null, height?: number | null): VideoFormat | null {
  if (platform === 'tiktok' || /\/shorts\/|\/reels?\//.test(url ?? '')) return 'short';
  if (width && height) return height > width ? 'short' : durationS != null && durationS <= 90 ? 'short' : 'long';
  if (durationS != null && Number.isFinite(durationS)) return durationS <= 90 ? 'short' : 'long';
  return null;
}

export const resourceFormat = (r: Pick<Resource, 'source' | 'duration' | 'width' | 'height'>) => formatOf(r.source.platform, r.source.url, r.duration, r.width, r.height);

