import type { Coverage, Resource, VideoFormat } from './types.ts';

/** One row of Review's file browser. */
export type ReviewRow = Resource & { coverage: Coverage | null; format: VideoFormat | null; analysis: 'none' | 'processing' | 'current' | 'stale' };

export type ReviewSort = 'newest' | 'oldest' | 'name' | 'duration';
export type ReviewFilter = 'all' | 'not_recognised' | 'recognised' | 'analysed' | 'short' | 'long';

export const isRecognised = (r: ReviewRow) => Boolean(r.coverage && [r.coverage.speech.state, r.coverage.visual.state].some((s) => s === 'complete' || s === 'partial' || s === 'no_speech_returned'));

export function sortAndFilter(rows: ReviewRow[], opts: { sort: ReviewSort; filter: ReviewFilter; query: string }): ReviewRow[] {
  const term = opts.query.trim().toLowerCase();
  const keep = rows.filter((r) => {
    if (term && ![r.name, r.source.creator, r.source.title].some((v) => v?.toLowerCase().includes(term))) return false;
    switch (opts.filter) {
      case 'not_recognised':
        return !isRecognised(r);
      case 'recognised':
        return isRecognised(r);
      case 'analysed':
        return r.analysis === 'current' || r.analysis === 'stale';
      case 'short':
      case 'long':
        return r.format === opts.filter;
      default:
        return true;
    }
  });
  const by: Record<ReviewSort, (a: ReviewRow, b: ReviewRow) => number> = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    duration: (a, b) => (b.duration ?? -1) - (a.duration ?? -1),
  };
  return [...keep].sort(by[opts.sort]);
}
