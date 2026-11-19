import { describe, expect, it } from 'vitest';
import { planEdit, reviseEdit, type PlanAsset, type PlanShot } from '../server/ai/edl.ts';

const shot = (id: string, startS: number, endS: number, extra: Partial<PlanShot> = {}): PlanShot => ({ id, startS, endS, visual: '', dialogue: 'No dialogue', onScreenText: '', audio: '', ...extra });
const video = (id: string, name: string, durationS: number, extra: Partial<PlanAsset> = {}): PlanAsset => ({ id, name, kind: 'video', durationS, ...extra });

describe('rule-based edit planning', () => {
  const shots = [shot('S01', 0, 4), shot('S02', 4, 8), shot('S03', 8, 12)];

  it('reserves footage made or named for a shot before filling the rest', () => {
    const plan = planEdit({ shots, aspect: '9:16', assets: [video('a', 'S03 hands.mp4', 10), video('b', 'broll.mp4', 10), video('c', 'take.mp4', 10, { shotId: 'S02' })] });
    expect(plan.clips.map((c) => c.assetId)).toEqual(['b', 'c', 'a']);
    expect(plan.clips.map((c) => c.reason)).toEqual(['Next unused asset', 'Generated for this shot', 'File name matches the shot']);
  });

  it('never reuses or invents footage: missing shots become labelled placeholders', () => {
    const plan = planEdit({ shots, aspect: '9:16', assets: [video('a', 'only.mp4', 10)] });
    expect(plan.clips.map((c) => c.assetId)).toEqual(['a', null, null]);
    expect(plan.notes.filter((n) => n.includes('no eligible asset'))).toHaveLength(2);
  });

  it('trims inside the asset and reports footage that is too short', () => {
    const plan = planEdit({ shots: [shot('S01', 0, 6)], aspect: '16:9', assets: [video('a', 'short.mp4', 3)] });
    expect(plan.clips[0]).toMatchObject({ inS: 0, outS: 3 });
    expect(plan.notes.join(' ')).toMatch(/shorter than the planned 6.0 s/);
  });

  it('does not match S1 against S10 by accident', () => {
    const plan = planEdit({ shots: [shot('S01', 0, 2), shot('S10', 2, 4)], aspect: '9:16', assets: [video('x', 'S10 final.mp4', 5), video('y', 'other.mp4', 5)] });
    expect(plan.clips.map((c) => c.assetId)).toEqual(['y', 'x']);
  });

  it('says when planned music or narration cannot be delivered', () => {
    const plan = planEdit({ shots: [shot('S01', 0, 4, { audio: 'Upbeat music', dialogue: 'Hello there' })], aspect: '9:16', assets: [video('a', 'a.mp4', 9)] });
    expect(plan.musicAssetId).toBeNull();
    expect(plan.notes.join(' ')).toMatch(/calls for music/);
    expect(plan.notes.join(' ')).toMatch(/Narration is not generated/);
  });

  it('revises pacing, the opening, and a single shot without touching the rest', () => {
    const assets = [video('a', 'a.mp4', 10), video('b', 'b.mp4', 10), video('c', 'c.mp4', 10), video('d', 'spare.mp4', 10)];
    const base = planEdit({ shots, aspect: '9:16', assets });
    const length = (p: typeof base) => p.clips.reduce((n, c) => n + (c.outS - c.inS), 0);

    const faster = reviseEdit({ shots, aspect: '9:16', assets, current: base, instruction: 'faster pacing please' });
    expect(length(faster)).toBeCloseTo(length(base) * 0.8, 1);

    const opening = reviseEdit({ shots, aspect: '9:16', assets, current: base, instruction: 'make the opening shorter' });
    expect(opening.clips[0].outS - opening.clips[0].inS).toBeCloseTo(2.4, 1);
    expect(opening.clips.slice(1)).toEqual(base.clips.slice(1));

    const swapped = reviseEdit({ shots, aspect: '9:16', assets, current: base, instruction: 'use a different shot for S02' });
    expect(swapped.clips[1].assetId).toBe('d');
    expect(swapped.clips[0]).toEqual(base.clips[0]);
  });
});
