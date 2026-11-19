/**
 * Deterministic edit planning. Used by Demo mode and as the rule set the model's
 * plan is checked against. Pure functions — no files, no network.
 */

export interface PlanShot {
  id: string;
  startS: number;
  endS: number;
  visual: string;
  dialogue: string;
  onScreenText: string;
  audio: string;
}

export interface PlanAsset {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  durationS: number | null;
  shotId?: string;
  description?: string;
}

export interface PlanClip {
  shotId: string;
  assetId: string | null;
  inS: number;
  outS: number;
  text: string;
  reason: string;
}

export interface PlanOut {
  clips: PlanClip[];
  musicAssetId: string | null;
  keepClipAudio: boolean;
  notes: string[];
}

export interface PlanInput {
  shots: PlanShot[];
  assets: PlanAsset[];
  aspect: string;
  current?: PlanOut | null;
  instruction?: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

function trimFor(asset: PlanAsset | undefined, planned: number) {
  if (!asset || asset.kind === 'image' || !asset.durationS) return { inS: 0, outS: round(planned) };
  const slack = asset.durationS - planned;
  const inS = slack > 0.4 ? 0.2 : 0;
  return { inS, outS: round(Math.min(asset.durationS, inS + planned)) };
}

export function planEdit(input: PlanInput): PlanOut {
  const visual = input.assets.filter((a) => a.kind === 'video' || a.kind === 'image');
  const notes: string[] = [];
  // Pass 1: assets made or named for a specific shot are reserved for it.
  const chosen = new Map<string, { asset: PlanAsset; reason: string }>();
  const used = new Set<string>();
  for (const [rule, reason] of [
    [(a: PlanAsset, shotId: string) => a.shotId === shotId, 'Generated for this shot'],
    [(a: PlanAsset, shotId: string) => new RegExp(`(^|[^a-z0-9])${shotId}([^0-9]|$)`, 'i').test(a.name), 'File name matches the shot'],
  ] as const) {
    for (const shot of input.shots) {
      if (chosen.has(shot.id)) continue;
      const asset = visual.find((a) => !used.has(a.id) && rule(a, shot.id));
      if (asset) {
        chosen.set(shot.id, { asset, reason });
        used.add(asset.id);
      }
    }
  }
  // Pass 2: remaining shots take the remaining footage in order; video before stills.
  for (const shot of input.shots) {
    if (chosen.has(shot.id)) continue;
    const free = visual.filter((a) => !used.has(a.id));
    const asset = free.find((a) => a.kind === 'video') ?? free[0];
    if (asset) {
      chosen.set(shot.id, { asset, reason: 'Next unused asset' });
      used.add(asset.id);
    }
  }
  const clips: PlanClip[] = input.shots.map((shot) => {
    const planned = Math.max(0.5, shot.endS - shot.startS);
    const pick = chosen.get(shot.id);
    if (!pick) {
      notes.push(`${shot.id}: no eligible asset — a labelled placeholder is shown instead.`);
      return { shotId: shot.id, assetId: null, inS: 0, outS: round(planned), text: shot.onScreenText, reason: 'No eligible asset' };
    }
    const { asset, reason } = pick;
    if (asset.kind === 'video' && asset.durationS && asset.durationS + 0.05 < planned)
      notes.push(`${shot.id}: "${asset.name}" is shorter than the planned ${planned.toFixed(1)} s, so the shot runs short.`);
    return { shotId: shot.id, assetId: asset.id, ...trimFor(asset, planned), text: shot.onScreenText, reason };
  });
  const music = input.assets.find((a) => a.kind === 'audio') ?? null;
  const wantsMusic = input.shots.some((s) => /music|track|beat|score/i.test(s.audio));
  if (wantsMusic && !music) notes.push('The plan calls for music, but no audio asset is marked for production use.');
  if (input.shots.some((s) => s.dialogue && !/^no dialogue$/i.test(s.dialogue.trim())))
    notes.push('Narration is not generated in this build: planned dialogue is not voiced. Clip audio is kept as recorded.');
  return { clips, musicAssetId: wantsMusic ? (music?.id ?? null) : null, keepClipAudio: true, notes };
}

/** Rule-based revision for Demo mode: covers the revisions named in PRD M10.2. */
export function reviseEdit(input: PlanInput): PlanOut {
  const current = input.current ?? planEdit(input);
  const text = (input.instruction ?? '').toLowerCase();
  const clips = current.clips.map((c) => ({ ...c }));
  const notes = current.notes.filter((n) => !n.startsWith('Revision:'));
  const assetById = new Map(input.assets.map((a) => [a.id, a]));
  const shorten = (clip: PlanClip, factor: number) => {
    clip.outS = round(clip.inS + Math.max(0.6, (clip.outS - clip.inS) * factor));
  };
  let applied = false;
  if (/open|first|intro|hook/.test(text) && /short|tight|trim|cut|quick|fast/.test(text) && clips[0]) {
    shorten(clips[0], 0.6);
    notes.push('Revision: opening shortened to about 60% of its previous length.');
    applied = true;
  } else if (/pac|fast|quick|tight|snapp|short/.test(text)) {
    clips.forEach((c) => shorten(c, 0.8));
    notes.push('Revision: every shot shortened by about 20% for faster pacing.');
    applied = true;
  } else if (/slow|longer|breath/.test(text)) {
    clips.forEach((c) => {
      const asset = c.assetId ? assetById.get(c.assetId) : undefined;
      const max = asset?.kind === 'video' && asset.durationS ? asset.durationS : Infinity;
      c.outS = round(Math.min(max, c.inS + (c.outS - c.inS) * 1.2));
    });
    notes.push('Revision: shots lengthened by up to 20% where the footage allows.');
    applied = true;
  }
  const shotMatch = /s\s?0?(\d{1,2})/i.exec(input.instruction ?? '');
  if (/differ|swap|replace|another|change/.test(text) && shotMatch) {
    const target = clips.find((c) => Number(c.shotId.replace(/\D/g, '')) === Number(shotMatch[1]));
    const used = new Set(clips.map((c) => c.assetId));
    const alt = input.assets.find((a) => (a.kind === 'video' || a.kind === 'image') && !used.has(a.id));
    if (target && alt) {
      const planned = target.outS - target.inS;
      target.assetId = alt.id;
      Object.assign(target, trimFor(alt, planned));
      target.reason = 'Swapped on request';
      notes.push(`Revision: ${target.shotId} now uses "${alt.name}".`);
    } else if (target) notes.push(`Revision: no unused asset is available to swap into ${target.shotId}.`);
    applied = true;
  }
  if (/remove|drop|delete/.test(text) && shotMatch) {
    const idx = clips.findIndex((c) => Number(c.shotId.replace(/\D/g, '')) === Number(shotMatch[1]));
    if (idx >= 0 && clips.length > 1) {
      const [removed] = clips.splice(idx, 1);
      notes.push(`Revision: ${removed.shotId} removed from the draft.`);
      applied = true;
    }
  }
  if (!applied) notes.push('Revision: Demo mode understands pacing, opening length, swapping a shot and removing a shot. This request was not applied.');
  return { ...current, clips, notes };
}
