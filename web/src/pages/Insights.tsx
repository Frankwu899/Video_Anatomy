import { ArrowRight, Lightbulb, Microscope, Play } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fmtTime, type Analysis, type Basis, type Citation, type Coverage, type Resource } from '../../../shared/types.ts';
import { api, fmtDate, useData } from '../api.ts';
import { JobStrip, NeedsProvider, useProject } from '../App.tsx';
import { Empty, Note, Spinner, useToast } from '../ui.tsx';

interface AnalysesData {
  current: Analysis | null;
  history: { id: string; status: Analysis['status']; error: string | null; createdAt: string; resourceIds: string[] }[];
  sources: Record<string, { name: string; trashed: boolean }>;
}

const BASIS: Record<Basis, { label: string; tone: string; help: string }> = {
  observed: { label: 'Observed', tone: 'ok', help: 'Visible or audible in the source.' },
  claim: { label: 'The video’s own claim', tone: 'warn', help: 'Something the video asserts. Not verified.' },
  interpretation: { label: 'Interpretation', tone: 'violet', help: 'A professional reading, not an established fact.' },
};

export function InsightsPage() {
  const { project, tick, kick, jobFor, base } = useProject();
  const navigate = useNavigate();
  const { fail } = useToast();
  const data = useData<AnalysesData>(`/projects/${project.id}/analyses`, [tick]);
  const lib = useData<{ resources: (Resource & { coverage: Coverage | null })[] }>(`/projects/${project.id}/library`, [tick]);
  const [instruction, setInstruction] = useState('');
  const job = jobFor('analysis');

  const selected = (lib.data?.resources ?? []).filter((r) => r.selected);
  const ready = selected.filter((r) => r.coverage && [r.coverage.speech.state, r.coverage.visual.state].some((s) => s === 'complete' || s === 'partial'));
  const analysis = data.data?.current ?? null;
  const result = analysis?.result;
  const lastRun = data.data?.history[0];
  const sameSet = analysis && selected.length === analysis.resourceIds.length && selected.every((r) => analysis.resourceIds.includes(r.id));

  const run = () => api.post(`/projects/${project.id}/analyses`, { instruction }).then(kick).catch(fail);

  // Citations open the exact source moment; a removed source is explained, never substituted.
  const Cite = ({ c }: { c: Citation }) => {
    const source = data.data?.sources[c.resourceId];
    const label = `${source?.name ?? c.resourceName} · ${fmtTime(c.startS)}`;
    if (!source)
      return (
        <span className="cite off" title="This source was permanently deleted. The analysis text is kept, but the moment can no longer be opened.">
          {c.resourceName} · {fmtTime(c.startS)} — source removed
        </span>
      );
    return (
      <button className="cite" title={c.supported ? `Open the source at ${fmtTime(c.startS)}` : 'No recognised evidence sits exactly at this moment — check the footage.'} onClick={() => navigate(`${base}/review/${c.resourceId}?t=${c.startS}&q=${encodeURIComponent(c.quote)}`)}>
        <Play size={11} /> <span className="truncate">{label}</span>
        {source.trashed && <span className="muted">(in Trash)</span>}
        {!c.supported && <span title="Timing uncertain">≈</span>}
      </button>
    );
  };

  if (!data.data || !lib.data) return <div className="page center"><Spinner /></div>;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Insights</h1>
        <p className="grow">How the references work, and what is worth borrowing.</p>
      </div>
      <NeedsProvider>Analysis uses an AI provider.</NeedsProvider>

      <section className="panel pad col">
        <div className="row wrap">
          <Microscope size={16} />
          <b>Sources selected for analysis</b>
          {selected.length === 0 ? <span className="muted">None yet</span> : selected.map((r) => (
            <Link key={r.id} to={`${base}/review/${r.id}`} className={`chip ${ready.includes(r) ? 'violet' : 'warn'}`} title={ready.includes(r) ? 'Open in Review' : 'Not recognised yet — open in Review to run recognition'} style={{ textDecoration: 'none' }}>
              {r.name}{!ready.includes(r) && ' · needs recognition'}
            </Link>
          ))}
          <Link to={`${base}/library`} className="small">Change selection</Link>
        </div>
        <div className="row wrap">
          <input className="input grow" style={{ minInlineSize: 220 }} aria-label="Optional focus for the analysis" placeholder="Optional focus — e.g. “how they handle the first three seconds”" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          <button className="btn primary" disabled={!ready.length || Boolean(job)} onClick={run}>
            <Lightbulb size={15} /> {analysis ? 'Analyse again' : 'Analyse'}
          </button>
        </div>
        {selected.length > 0 && !ready.length && <p className="muted small">Run recognition on at least one selected source first. Completed recognition is reused — changing your Brief never makes you pay for it again.</p>}
        {analysis && !sameSet && !job && <p className="muted small">The selection has changed since this analysis was made. The saved analysis below stays available until a new one succeeds.</p>}
        <JobStrip job={job} />
        {lastRun && lastRun.status !== 'complete' && lastRun.status !== 'processing' && !job && (
          <Note kind="warn">
            The most recent run {lastRun.status === 'stopped' ? 'was stopped' : lastRun.status === 'interrupted' ? 'was interrupted when the app closed' : `failed: ${lastRun.error ?? 'unknown reason'}`}. {analysis ? 'Your previous analysis is still shown below.' : 'Nothing was saved.'}
          </Note>
        )}
      </section>

      {!result ? (
        <section className="panel grow">
          <Empty icon={<Lightbulb size={30} />} title="No analysis yet">
            <p>Select references in the Library, recognise them in Review, then analyse. You get a structure flow, a few key insights, and examples that open at the exact source moment. No Brief is required.</p>
          </Empty>
        </section>
      ) : (
        <div className="scroll grow col gap-12" style={{ paddingBlockEnd: 16 }}>
          <section className="panel pad col">
            <div className="row between wrap">
              <span className="eyebrow">Analysis · {fmtDate(analysis!.createdAt)}</span>
              {analysis!.instruction && <span className="muted small">Focus: {analysis!.instruction}</span>}
            </div>
            <h2 style={{ fontSize: 18 }}>{result.headline}</h2>
          </section>

          {result.references.map((ref) => (
            <section key={ref.resourceId} className="panel pad col gap-12" aria-label={`Structure of ${ref.resourceName}`}>
              <div className="row between wrap">
                <h2>Structure flow — {data.data!.sources[ref.resourceId]?.name ?? ref.resourceName}</h2>
                {data.data!.sources[ref.resourceId] ? <Link className="btn sm" to={`${base}/review/${ref.resourceId}`}>Open in Review</Link> : <span className="chip">Source removed</span>}
              </div>
              {/* An ordered list: readable as a flow visually and as a sequence to assistive tech. */}
              <ol className="flow">
                {ref.beats.map((b) => (
                  <li key={b.id}>
                    <button className="flow-node" disabled={!data.data!.sources[ref.resourceId]} onClick={() => navigate(`${base}/review/${ref.resourceId}?t=${b.startS}`)} title="Open this beat in Review">
                      <span className="row between"><b>{b.label}</b><span className="mono small muted">{fmtTime(b.startS)}–{fmtTime(b.endS)}</span></span>
                      <span className="small" style={{ color: 'var(--violet-strong)', fontWeight: 600 }}>{b.role}</span>
                      <span className="small muted">{b.description}</span>
                    </button>
                  </li>
                ))}
              </ol>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {([['Likely goal', ref.likelyGoal], ['Core message', ref.coreMessage], ['Likely audience', ref.audience], ['Hook', ref.hook], ['Call to action', ref.cta]] as const).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}>
                    <dt className="eyebrow">{k}</dt>
                    <dd style={{ margin: 0 }}>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="muted small">Goal and audience are readings of the footage, not facts supplied by the brand.</p>
            </section>
          ))}

          <div className="row between" style={{ paddingInline: 4 }}>
            <h2>Key insights</h2>
            <span className="muted small">{result.insights.length} — each links to the moment that supports it</span>
          </div>
          {result.insights.map((ins) => (
            <article key={ins.id} className="panel insight">
              <div className="row between wrap">
                <h2>{ins.title}</h2>
                <span className={`chip ${BASIS[ins.basis].tone}`} title={BASIS[ins.basis].help}>{BASIS[ins.basis].label}</span>
              </div>
              <dl>
                <dt>Technique</dt><dd>{ins.technique}</dd>
                <dt>Likely function</dt><dd>{ins.function}</dd>
                <dt>Example</dt>
                <dd className="col gap-4">
                  <span>{ins.example}</span>
                  <span className="row wrap">{ins.citations.length ? ins.citations.map((c, n) => <Cite key={n} c={c} />) : <span className="muted small">No specific moment was cited for this insight.</span>}</span>
                </dd>
                <dt>For your video</dt><dd>{ins.adaptation}</dd>
              </dl>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn sm" onClick={() => navigate(`${base}/plan`, { state: { instruction: `Build on the insight “${ins.title}”: ${ins.adaptation}` } })}>
                  Develop into a direction <ArrowRight size={13} />
                </button>
              </div>
            </article>
          ))}

          {result.comparison && (
            <section className="panel pad col">
              <h2>Across the references</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                <div><span className="eyebrow">Shared patterns</span><ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{result.comparison.shared.map((s) => <li key={s}>{s}</li>)}</ul></div>
                <div><span className="eyebrow">Meaningful differences</span><ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{result.comparison.differences.map((s) => <li key={s}>{s}</li>)}</ul></div>
                <div><span className="eyebrow">When each suits</span><p style={{ marginBlockStart: 4 }}>{result.comparison.whenToUse}</p></div>
              </div>
            </section>
          )}

          {result.limitations.length > 0 && (
            <Note kind="plain">
              <b>Limits of this analysis.</b> It cannot show what caused a video’s performance, and it does not verify product claims.
              <ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{result.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
            </Note>
          )}
        </div>
      )}
    </div>
  );
}
