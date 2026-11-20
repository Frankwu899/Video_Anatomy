import { ArrowRight, ChevronLeft, ChevronRight, Film, Microscope, Music, Pencil, RotateCcw, ScanSearch, Search, Sparkles, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fmtTime, type Coverage, type Evidence, type Resource, type Track, type TrackCoverage, type VideoAnalysis, type VideoFormat } from '../../../shared/types.ts';
import { isRecognised, sortAndFilter, type ReviewFilter, type ReviewRow, type ReviewSort } from '../../../shared/review.ts';
import { fmtDate } from '../api.ts';
import { PLATFORM_LABEL } from './Discover.tsx';
import { api, useData } from '../api.ts';
import { JobStrip, NeedsProvider, useProject } from '../App.tsx';
import { Empty, Note, Spinner, tabKeys, useToast } from '../ui.tsx';

interface ReviewData {
  resource: Resource;
  coverage: Coverage;
  evidence: Evidence[];
  estimate: { audioMinutes: number; frames: number; visionCalls: number; remainingOnly: boolean; note: string } | null;
  analysis: { current: VideoAnalysis | null; evidenceChanged: boolean; last: VideoAnalysis | null };
  format: VideoFormat | null;
}

const TRACK_LABEL: Record<Track, string> = { speech: 'Speech', screen_text: 'On-screen text', visual: 'Visual' };
const TIMING_NOTE: Record<Evidence['timing'], string> = {
  provider: 'Timing reported by the transcriber, to the phrase — not frame-accurate.',
  approximate: 'Approximate timing: the transcriber gave text without timestamps, so it was spread across this section.',
  sampled: 'One sampled frame at this moment — not a continuous observation.',
};

function coverageLine(label: string, c: TrackCoverage) {
  const text: Record<string, string> = {
    not_run: 'not run yet',
    processing: 'in progress',
    complete: 'complete',
    partial: `partial — ${c.done} of ${c.total} sections`,
    failed: 'failed',
    no_audio_track: 'no audio track in this file',
    no_speech_returned: 'no speech returned',
  };
  const tone = c.state === 'complete' ? 'ok' : c.state === 'partial' || c.state === 'failed' ? 'warn' : c.state === 'processing' ? 'violet' : '';
  return (
    <span className={`chip ${tone}`} title={c.note}>
      {label}: {text[c.state]}
    </span>
  );
}

export function ReviewPage() {
  const { project, tick, kick, jobFor, base } = useProject();
  const { resourceId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const listData = useData<ReviewRow[]>(`/projects/${project.id}/review-list`, [tick]);
  const sources = listData.data ?? [];
  const review = useData<ReviewData>(resourceId ? `/resources/${resourceId}/review` : null, [tick]);
  const [panelTab, setPanelTab] = useState<'evidence' | 'analysis'>(params.get('tab') === 'analysis' ? 'analysis' : 'evidence');
  const analysisJob = jobFor('video-analysis', resourceId);
  const { fail, toast } = useToast();

  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [filter, setFilter] = useState<Track | 'all'>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [follow, setFollow] = useState(true);
  const list = useRef<HTMLDivElement>(null);

  const data = review.data && review.data.resource.id === resourceId ? review.data : null;
  const duration = data?.resource.duration ?? 0;
  const job = jobFor('recognition', resourceId);

  const seek = useCallback((t: number, play = false) => {
    const el = video.current;
    setTime(t);
    if (!el) return;
    el.currentTime = Math.max(0, t);
    if (play) void el.play().catch(() => undefined);
  }, []);

  // A citation link carries ?t= (moment) and ?q= (the wording the analysis relied on).
  const citedT = params.get('t') ? Number(params.get('t')) : null;
  const citedQuote = params.get('q');
  useEffect(() => {
    if (citedT != null && data) seek(citedT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citedT, data?.resource.id]);

  const evidence = data?.evidence ?? [];
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return evidence.filter((e) => (filter === 'all' || e.track === filter) && (!term || e.text.toLowerCase().includes(term)));
  }, [evidence, filter, search]);

  const isNow = (e: Evidence) => (e.endS == null ? Math.abs(e.startS - time) < 0.75 : time >= e.startS && time < e.endS);
  const citedId = useMemo(() => {
    if (citedT == null) return null;
    const near = evidence.filter((e) => e.startS <= citedT + 0.6 && (e.endS ?? e.startS) >= citedT - 0.6);
    return (near.find((e) => citedQuote && (e.text === citedQuote || e.originalText === citedQuote)) ?? near[0])?.id ?? null;
  }, [evidence, citedT, citedQuote]);
  const cited = evidence.find((e) => e.id === citedId);

  // Keep the current moment in view while playing, unless the user is reading elsewhere.
  const nowId = shown.find(isNow)?.id;
  useEffect(() => {
    if (!follow || !nowId || editing) return;
    list.current?.querySelector(`[data-ev="${nowId}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [nowId, follow, editing]);
  useEffect(() => {
    if (citedId) list.current?.querySelector(`[data-ev="${citedId}"]`)?.scrollIntoView({ block: 'center' });
  }, [citedId, data?.resource.id]);

  const moments = useMemo(() => [...new Set(shown.map((e) => Math.round(e.startS * 10) / 10))].sort((a, b) => a - b), [shown]);
  const step = (dir: 1 | -1) => {
    const next = dir === 1 ? moments.find((m) => m > time + 0.15) : [...moments].reverse().find((m) => m < time - 0.15);
    if (next != null) seek(next);
  };

  const recognise = () => api.post(`/resources/${resourceId}/recognize`).then(kick).catch(fail);
  const saveEdit = (e: Evidence) => api.patch(`/evidence/${e.id}`, { text: draft }).then(() => (setEditing(null), review.reload(), toast('Correction saved.', 'The original wording is kept and can be restored.'))).catch(fail);
  const revert = (e: Evidence) => api.post(`/evidence/${e.id}/revert`).then(() => review.reload()).catch(fail);

  if (!resourceId) return <ReviewBrowser rows={sources} loading={listData.loading} />;

  if (review.error) return <div className="page"><Note kind="bad">{review.error.message} <Link to={`${base}/review`}>Choose another source</Link></Note></div>;
  if (!data) return <div className="page center"><Spinner /></div>;

  const { resource, coverage } = data;
  const needsWork = [coverage.speech, coverage.visual].some((c) => ['not_run', 'partial', 'failed'].includes(c.state));
  const hasSome = evidence.length > 0;
  const beats = (data.analysis.current?.result?.structure ?? []).map((b, i) => ({ ...b, id: `B${i}` }));
  const runAnalysis = (recognizeFirst: boolean) => api.post(`/resources/${resource.id}/analyse`, { recognizeFirst }).then(() => (setPanelTab('analysis'), kick())).catch(fail);
  const pct = (t: number) => `${duration ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%`;
  const missing = [...coverage.speech.missing.map((m) => ({ ...m, track: 'Speech' })), ...coverage.visual.missing.map((m) => ({ ...m, track: 'Frames' }))];
  const clickTrack = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * duration);
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Review</h1>
        <Link className="btn ghost sm" to={`${base}/review`} title="All references"><ChevronLeft size={14} /> All</Link>
        <select className="select" style={{ inlineSize: 'auto', maxInlineSize: 360 }} aria-label="Source" value={resource.id} onChange={(e) => navigate(`${base}/review/${e.target.value}`)}>
          {sources.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
          {!sources.some((r) => r.id === resource.id) && <option value={resource.id}>{resource.name}</option>}
        </select>
        <div className="row wrap grow">
          {coverageLine('Speech', coverage.speech)}
          {coverageLine('Frames', coverage.visual)}
        </div>
        {!job && needsWork && (
          <button className="btn primary" onClick={recognise} title={data.estimate?.note}>
            {hasSome ? <RotateCcw size={15} /> : <ScanSearch size={15} />} {hasSome ? 'Retry missing parts' : 'Recognise'}
          </button>
        )}
      </div>

      {resource.trashedAt && <Note kind="warn">This source is in Trash. Its evidence is intact; restore it to keep working with it.</Note>}
      <NeedsProvider>Recognition uses an AI provider.</NeedsProvider>
      <JobStrip job={job} />
      {!job && needsWork && data.estimate && (
        <Note kind="plain">
          {data.estimate.remainingOnly ? 'Only the missing parts will be processed' : 'Recognition will process'}: about {data.estimate.audioMinutes} min of audio and {data.estimate.frames} sampled frame{data.estimate.frames === 1 ? '' : 's'}. {data.estimate.note}
        </Note>
      )}
      {coverage.speech.note && coverage.speech.state !== 'complete' && <Note kind="plain">{coverage.speech.note}</Note>}

      <div className="split" style={{ gridTemplateColumns: 'minmax(0, 1.25fr) minmax(300px, 1fr)' }}>
        <section className="panel pad" style={{ gap: 8 }} aria-label="Source playback and timeline">
          <div className="player">
            {resource.kind === 'video' ? (
              <video ref={video} key={resource.id} src={`/api/resources/${resource.id}/file`} controls preload="metadata" onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onError={() => toast('This file cannot be played here.', 'Recognition results are unaffected — playback and recognition are separate.')} />
            ) : (
              <audio ref={video as unknown as React.RefObject<HTMLAudioElement>} key={resource.id} src={`/api/resources/${resource.id}/file`} controls style={{ inlineSize: '90%' }} onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} />
            )}
          </div>

          <div className="row">
            <button className="btn sm" onClick={() => step(-1)} disabled={!moments.length}><ChevronLeft size={14} /> Previous moment</button>
            <button className="btn sm" onClick={() => step(1)} disabled={!moments.length}>Next moment <ChevronRight size={14} /></button>
            <span className="mono grow" style={{ textAlign: 'end' }}>{fmtTime(time)} / {fmtTime(duration)}</span>
          </div>

          <div className="timeline" role="group" aria-label="Evidence timeline">
            <div className="tl-row">
              <span />
              <div className="tl-track ruler">
                {Array.from({ length: 6 }, (_, i) => (duration * i) / 5).map((t) => (
                  <span key={t} className="tl-tick" style={{ insetInlineStart: pct(t) }}>{fmtTime(t)}</span>
                ))}
              </div>
            </div>
            {beats.length > 0 && (
              <div className="tl-row">
                <span title="From this video’s analysis">Structure</span>
                <div className="tl-track" onClick={clickTrack}>
                  {beats.map((b) => (
                    <button key={b.id} className="tl-seg beat" style={{ insetInlineStart: pct(b.startS), inlineSize: `calc(${pct(b.endS - b.startS)} - 2px)` }} title={`${b.label} — ${b.role}`} onClick={(e) => (e.stopPropagation(), seek(b.startS))}>
                      {b.label}
                    </button>
                  ))}
                  <i className="tl-head" style={{ insetInlineStart: pct(time) }} />
                </div>
              </div>
            )}
            {(['speech', 'screen_text', 'visual'] as const).map((track) => (
              <div key={track} className="tl-row">
                <span>{TRACK_LABEL[track]}</span>
                <div className="tl-track" onClick={clickTrack}>
                  {(track === 'speech' ? coverage.speech.missing : track === 'visual' ? coverage.visual.missing : []).map((m) => (
                    <span key={`${m.startS}`} className="tl-seg gap" style={{ insetInlineStart: pct(m.startS), inlineSize: pct(Math.max(m.endS - m.startS, duration / 120)) }} title={`Not recognised (${fmtTime(m.startS)}–${fmtTime(m.endS)}): ${m.reason}`} />
                  ))}
                  {evidence.filter((e) => e.track === track).map((e) =>
                    e.endS != null ? (
                      <button key={e.id} className={`tl-seg speech ${isNow(e) ? 'on' : ''}`} style={{ insetInlineStart: pct(e.startS), inlineSize: `calc(${pct(e.endS - e.startS)} - 1px)`, opacity: e.timing === 'approximate' ? 0.55 : 1 }} aria-label={`${fmtTime(e.startS)} ${e.text}`} title={e.text} onClick={(ev) => (ev.stopPropagation(), seek(e.startS))} />
                    ) : (
                      <button key={e.id} className={`tl-dot ${track} ${isNow(e) ? 'on' : ''}`} style={{ insetInlineStart: pct(e.startS) }} aria-label={`${fmtTime(e.startS)} ${e.text}`} title={e.text} onClick={(ev) => (ev.stopPropagation(), seek(e.startS))} />
                    ),
                  )}
                  <i className="tl-head" style={{ insetInlineStart: pct(time) }} />
                </div>
              </div>
            ))}
            <p className="muted small" style={{ marginBlockStart: 4 }}>
              Bars are spoken phrases. Diamonds and dots are single sampled frames — what lies between them was not observed.
              {missing.length > 0 && ' Hatched areas were not recognised.'}
            </p>
          </div>
        </section>

        <section className="panel" aria-label="Evidence and analysis">
          <div className="panel-head" role="tablist" aria-label="Panel" style={{ minBlockSize: 40, paddingBlock: 6 }} onKeyDown={tabKeys}>
            <button type="button" id="tab-evidence" role="tab" tabIndex={panelTab === 'evidence' ? 0 : -1} aria-selected={panelTab === 'evidence'} className={`btn sm ${panelTab === 'evidence' ? 'primary' : 'ghost'}`} onClick={() => setPanelTab('evidence')}>
              <ScanSearch size={13} /> Evidence
            </button>
            <button type="button" id="tab-analysis" role="tab" tabIndex={panelTab === 'analysis' ? 0 : -1} aria-selected={panelTab === 'analysis'} className={`btn sm ${panelTab === 'analysis' ? 'primary' : 'ghost'}`} onClick={() => setPanelTab('analysis')}>
              <Microscope size={13} /> Video analysis
              {data.analysis.current ? <span className={`chip ${data.analysis.evidenceChanged ? 'warn' : 'ok'}`} style={{ marginInlineStart: 4 }}>{data.analysis.evidenceChanged ? 'Out of date' : 'Done'}</span> : null}
            </button>
          </div>
          {panelTab === 'analysis' ? (
            <div role="tabpanel" aria-labelledby="tab-analysis" className="col grow" style={{ minBlockSize: 0 }}>
              <AnalysisPanel data={data} job={analysisJob ?? (job && !hasSome ? job : undefined)} onRun={runAnalysis} onSeek={(t) => seek(t, true)} />
            </div>
          ) : (
          <div role="tabpanel" aria-labelledby="tab-evidence" className="col grow" style={{ minBlockSize: 0, gap: 0 }}>
          <div className="panel-head" style={{ flexWrap: 'wrap' }}>
            <div className="row" role="tablist" aria-label="Filter evidence" onKeyDown={tabKeys}>
              {(['all', 'speech', 'screen_text', 'visual'] as const).map((f) => (
                <button type="button" key={f} role="tab" tabIndex={filter === f ? 0 : -1} aria-selected={filter === f} className={`btn sm ${filter === f ? 'primary' : 'ghost'}`} onClick={() => setFilter(f)}>
                  {f === 'all' ? 'All' : TRACK_LABEL[f]}
                </button>
              ))}
            </div>
            <label className="grow" style={{ position: 'relative', minInlineSize: 120 }}>
              <span className="sr-only">Search the transcript and notes</span>
              <Search size={14} style={{ position: 'absolute', insetInlineStart: 9, insetBlockStart: 9, color: 'var(--ink-3)' }} />
              <input className="input" style={{ paddingInlineStart: 28 }} placeholder="Search transcript" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <label className="check small" title="Scroll the list to the moment being played">
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
            </label>
          </div>
          {cited && citedQuote && cited.text !== citedQuote && (
            <div style={{ padding: '8px 12px 0' }}>
              <Note kind="plain">The analysis relied on earlier wording at this moment: “{citedQuote}”. It has since been corrected to the text shown below.</Note>
            </div>
          )}
          {citedT != null && !cited && hasSome && (
            <div style={{ padding: '8px 12px 0' }}>
              <Note kind="warn">The analysis points to {fmtTime(citedT)}, but there is no recognised evidence at exactly that moment. The player is positioned there so you can check the footage.</Note>
            </div>
          )}
          <div className="scroll grow" ref={list} style={{ padding: 6 }}>
            {!hasSome ? (
              <Empty icon={<ScanSearch size={28} />} title="No evidence yet">
                <p>Recognition extracts the transcript, on-screen text and notes on sampled frames, each placed on the timeline.</p>
              </Empty>
            ) : shown.length === 0 ? (
              <Empty title="Nothing matches" />
            ) : (
              shown.map((e) => (
                <div key={e.id} data-ev={e.id} className={`ev ${isNow(e) ? 'now' : ''} ${e.id === citedId ? 'cited' : ''}`}>
                  <button className="mono" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--violet-strong)', textAlign: 'start' }} title={TIMING_NOTE[e.timing]} onClick={() => seek(e.startS, true)}>
                    {e.timing === 'approximate' ? '~' : ''}{fmtTime(e.startS)}
                  </button>
                  <div className="col gap-4">
                    <span className={`tag ${e.track}`}>
                      {TRACK_LABEL[e.track]}
                      {e.timing === 'sampled' && <span className="muted" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}> · frame sample</span>}
                      {e.editedAt && <span className="chip violet" style={{ marginInlineStart: 6, textTransform: 'none' }}>Corrected</span>}
                    </span>
                    {editing === e.id ? (
                      <>
                        <textarea className="textarea" autoFocus aria-label="Corrected text" value={draft} onChange={(ev) => setDraft(ev.target.value)} />
                        <div className="row">
                          <button className="btn sm primary" disabled={!draft.trim()} onClick={() => saveEdit(e)}>Save correction</button>
                          <button className="btn sm ghost" onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      </>
                    ) : (
                      <span className="pre">{highlight(e.text, search)}</span>
                    )}
                    {e.editedAt && editing !== e.id && <span className="muted small">Recognised as: “{e.originalText}”</span>}
                  </div>
                  {editing !== e.id && (
                    <div className="row gap-4">
                      {e.editedAt && (
                        <button className="btn ghost icon sm" aria-label="Restore the recognised text" title="Restore the recognised text" onClick={() => revert(e)}>
                          <Undo2 size={13} />
                        </button>
                      )}
                      <button className="btn ghost icon sm" aria-label="Correct this text" title="Correct this text" onClick={() => (setEditing(e.id), setDraft(e.text))}>
                        <Pencil size={13} />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
          {missing.length > 0 && !job && (
            <div style={{ padding: '8px 12px', borderBlockStart: '1px solid var(--line)' }} className="small">
              <b>Missing:</b> {missing.slice(0, 4).map((m) => `${m.track} ${fmtTime(m.startS)}–${fmtTime(m.endS)} (${m.reason})`).join(' · ')}
              {missing.length > 4 && ` · and ${missing.length - 4} more`}. Finished parts and your corrections are kept when you retry.
            </div>
          )}
          </div>
          )}
        </section>
      </div>
    </div>
  );
}

function highlight(text: string, term: string) {
  const t = term.trim();
  if (!t) return text;
  const i = text.toLowerCase().indexOf(t.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + t.length)}</mark>
      {text.slice(i + t.length)}
    </>
  );
}

// ---------- File browser ----------

const FILTERS: [ReviewFilter, string][] = [
  ['all', 'All'],
  ['not_recognised', 'Not recognised'],
  ['recognised', 'Recognised'],
  ['analysed', 'Analysed'],
  ['short', 'Short-form'],
  ['long', 'Long-form'],
];

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function ReviewBrowser({ rows, loading }: { rows: ReviewRow[]; loading: boolean }) {
  const { base } = useProject();
  const navigate = useNavigate();
  const [sort, setSortState] = useState<ReviewSort>(() => readPref('va.reviewSort', 'newest'));
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [query, setQuery] = useState('');
  const setSort = (v: ReviewSort) => {
    setSortState(v);
    try {
      localStorage.setItem('va.reviewSort', v);
    } catch {
      /* storage unavailable */
    }
  };
  const shown = sortAndFilter(rows, { sort, filter, query });
  const count = (f: ReviewFilter) => sortAndFilter(rows, { sort, filter: f, query: '' }).length;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Review</h1>
        <p className="grow">Open a reference to play it against its transcript, on-screen text and frame notes — and to analyse it.</p>
      </div>
      <section className="panel grow" style={{ display: 'flex', flexDirection: 'column', minBlockSize: 0 }} aria-label="References">
        <div className="panel-head" style={{ flexWrap: 'wrap', rowGap: 8 }}>
          <label style={{ position: 'relative' }}>
            <span className="sr-only">Search references</span>
            <Search size={14} style={{ position: 'absolute', insetInlineStart: 9, insetBlockStart: 9, color: 'var(--ink-3)' }} />
            <input className="input" style={{ paddingInlineStart: 28, inlineSize: 220 }} placeholder="Search name or creator" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="row wrap grow" role="radiogroup" aria-label="Show">
            {FILTERS.map(([f, label]) => (
              <button key={f} role="radio" aria-checked={filter === f} className={`chip ${filter === f ? 'violet' : ''}`} style={{ cursor: 'pointer', border: 0 }} onClick={() => setFilter(f)}>
                {label} {f !== 'all' && <span className="muted">{count(f)}</span>}
              </button>
            ))}
          </div>
          <label className="row small">
            Sort
            <select className="select" style={{ inlineSize: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value as ReviewSort)}>
              <option value="newest">Date added — newest</option>
              <option value="oldest">Date added — oldest</option>
              <option value="name">Name</option>
              <option value="duration">Duration — longest</option>
            </select>
          </label>
        </div>
        {rows.length === 0 && !loading ? (
          <Empty icon={<Film size={30} />} title="No references yet">
            <p>Find videos in Discover, paste links, or upload files in the Library.</p>
            <div className="row">
              <Link className="btn primary" to={`${base}/discover`}>Discover</Link>
              <Link className="btn" to={`${base}/library`}>Library</Link>
            </div>
          </Empty>
        ) : shown.length === 0 ? (
          <Empty icon={<Search size={28} />} title="Nothing matches" />
        ) : (
          <div className="table-wrap grow" role="region" aria-label="Reference list" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Format</th>
                  <th className="num">Duration</th>
                  <th>Added</th>
                  <th>Recognition</th>
                  <th>Analysis</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`${base}/review/${r.id}`)}>
                    <td>
                      <Link to={`${base}/review/${r.id}`} className="row" style={{ color: 'inherit', textDecoration: 'none' }} onClick={(e) => e.stopPropagation()}>
                        <ReviewThumb r={r} />
                        <span className="col" style={{ gap: 0, minInlineSize: 0 }}>
                          <span className="truncate" style={{ fontWeight: 600, maxInlineSize: 380 }}>{r.name}</span>
                          <span className="muted small truncate">
                            {[r.source.creator, r.source.platform ? PLATFORM_LABEL[r.source.platform] ?? r.source.platform : r.origin === 'upload' ? 'Uploaded' : ''].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td>{r.format ? <span className={`chip ${r.format === 'short' ? 'violet' : 'blue'}`}>{r.format === 'short' ? 'Short' : 'Long'}</span> : <span className="muted">—</span>}</td>
                    <td className="num">{fmtTime(r.duration)}</td>
                    <td className="muted">{fmtDate(r.createdAt)}</td>
                    <td>{r.coverage && (r.coverage.speech.state === 'processing' || r.coverage.visual.state === 'processing') ? <span className="chip violet">Running…</span> : isRecognised(r) ? <span className={`chip ${r.coverage!.speech.state === 'partial' || r.coverage!.visual.state === 'partial' ? 'warn' : 'ok'}`}>{r.coverage!.speech.state === 'partial' || r.coverage!.visual.state === 'partial' ? 'Partial' : 'Done'}</span> : <span className="chip">Not yet</span>}</td>
                    <td>{{ none: <span className="chip">Not yet</span>, processing: <span className="chip violet">Running…</span>, current: <span className="chip ok">Done</span>, stale: <span className="chip warn" title="Evidence was corrected after the analysis">Out of date</span> }[r.analysis]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function ReviewThumb({ r }: { r: Resource }) {
  const [ok, setOk] = useState(true);
  return (
    <span className="thumb" style={{ inlineSize: 64, blockSize: 40 }}>
      {r.kind === 'video' && ok ? <img src={`/api/resources/${r.id}/thumb`} alt="" loading="lazy" onError={() => setOk(false)} /> : r.kind === 'audio' ? <Music size={16} /> : <Film size={16} />}
    </span>
  );
}

// ---------- Per-video analysis panel ----------

function AnalysisPanel({ data, job, onRun, onSeek }: { data: ReviewData; job: ReturnType<ReturnType<typeof useProject>['jobFor']>; onRun: (recognizeFirst: boolean) => void; onSeek: (t: number) => void }) {
  const { base } = useProject();
  const { current, evidenceChanged, last } = data.analysis;
  const a = current?.result;
  const recognised = data.evidence.length > 0;
  const failed = last && last.id !== current?.id && (last.status === 'failed' || last.status === 'stopped' || last.status === 'interrupted') ? last : null;

  return (
    <div className="scroll grow panel-body col gap-12">
      <JobStrip job={job} />
      <NeedsProvider>Analysis uses an AI provider.</NeedsProvider>
      {failed && !job && <Note kind="warn">The last attempt {failed.status === 'failed' ? `failed: ${failed.error ?? 'unknown reason'}` : failed.status === 'stopped' ? 'was stopped' : 'was interrupted when the app closed'}.{current ? ' The previous analysis is still shown.' : ''}</Note>}
      {!a ? (
        !job && (
          <Empty icon={<Microscope size={28} />} title="Not analysed yet">
            <p>One short breakdown of this video: its structure, the few techniques that carry it, the hook and the call to action — each linked to its moment. It runs only when you ask.</p>
            {recognised ? (
              <button className="btn primary" onClick={() => onRun(false)}>
                <Sparkles size={15} /> Analyse this video
              </button>
            ) : (
              <>
                <button className="btn primary" onClick={() => onRun(true)}>
                  <Sparkles size={15} /> Recognise and analyse
                </button>
                {data.estimate && <small className="muted">Recognition first: about {data.estimate.audioMinutes} min of audio and {data.estimate.frames} sampled frames. {data.estimate.note}</small>}
              </>
            )}
          </Empty>
        )
      ) : (
        <>
          <div className="row wrap">
            <span className={`chip ${a.format === 'short' ? 'violet' : 'blue'}`}>{a.format === 'short' ? 'Short-form' : 'Long-form'}</span>
            <span className="muted small grow">Analysed {fmtDate(current!.createdAt)}</span>
            <button className="btn sm" disabled={Boolean(job)} onClick={() => onRun(false)}>
              <RotateCcw size={12} /> Re-run
            </button>
          </div>
          {evidenceChanged && <Note kind="warn">The transcript or notes changed after this analysis. Re-run to include the changes — the current analysis is kept until a new one succeeds.</Note>}
          <dl className="va-facts">
            <dt>Hook</dt>
            <dd>{a.hook}</dd>
            <dt>Call to action</dt>
            <dd>{a.cta}</dd>
          </dl>
          <div className="col gap-4">
            <span className="eyebrow">Structure</span>
            <ol className="va-beats">
              {a.structure.map((b, i) => (
                <li key={i}>
                  <button className="va-time" onClick={() => onSeek(b.startS)} title="Play from here">
                    {fmtTime(b.startS)}–{fmtTime(b.endS)}
                  </button>
                  <div>
                    <b>{b.label}</b> <span className="muted">— {b.role}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="col gap-4">
            <span className="eyebrow">Techniques</span>
            {a.techniques.map((t, i) => (
              <div key={i} className="va-tech">
                <div className="row between">
                  <b>{t.name}</b>
                  <button className={`cite ${t.supported ? '' : 'off'}`} onClick={() => onSeek(t.startS)} title={t.supported ? 'Play this moment' : 'No recognised evidence exactly here — check the footage'}>
                    ▶ {fmtTime(t.startS)}
                    {t.supported ? '' : ' ≈'}
                  </button>
                </div>
                <span>{t.whatItDoes}</span>
                {t.quote && <span className="muted small">“{t.quote}”</span>}
              </div>
            ))}
          </div>
          {a.limits.length > 0 && <Note kind="plain">{a.limits.join(' · ')}</Note>}
          <Link className="btn sm" style={{ alignSelf: 'flex-start' }} to={`${base}/insights`}>
            Use it in a blueprint <ArrowRight size={13} />
          </Link>
        </>
      )}
    </div>
  );
}
