import { ArrowRight, Ban, GitBranch, Layers, Lightbulb, Play, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Blueprint, BlueprintCitation, Video } from '../../../shared/types.ts';
import { fmtTime } from '../../../shared/types.ts';
import { isRecognised, type ReviewRow } from '../../../shared/review.ts';
import { api, fmtDate, useData } from '../api.ts';
import { JobStrip, NeedsProvider, useProject } from '../App.tsx';
import { Empty, Modal, Note, Spinner, useToast } from '../ui.tsx';

interface InsightsData {
  current: Blueprint | null;
  history: { id: string; status: Blueprint['status']; error: string | null; createdAt: string; resourceIds: string[] }[];
  sources: Record<string, { name: string; trashed: boolean }>;
  legacyAnalysis: boolean;
}
interface Check {
  count: number;
  needsRecognition: { id: string; name: string }[];
  needsAnalysis: number;
  formats: { short: string[]; long: string[] };
}

const SET_LABEL = { single: 'One reference', series: 'Series · same creator', mixed: 'Mixed sources' } as const;

export function InsightsPage() {
  const { project, base, tick, kick, jobFor } = useProject();
  const navigate = useNavigate();
  const { fail } = useToast();
  const data = useData<InsightsData>(`/projects/${project.id}/blueprints`, [tick]);
  const refs = useData<ReviewRow[]>(`/projects/${project.id}/review-list`, [tick]);
  const [instruction, setInstruction] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
  const [split, setSplit] = useState<{ short: string[]; long: string[] } | null>(null);
  const [using, setUsing] = useState(false);
  const job = jobFor('blueprint');

  const rows = refs.data ?? [];
  const selected = useMemo(() => rows.filter((r) => r.selected), [rows]);
  const selectedKey = selected.map((r) => r.id).join(',');

  useEffect(() => {
    setSplit(null);
    if (!selected.length) return setCheck(null);
    api.post<Check>(`/projects/${project.id}/blueprints/check`, { resourceIds: selected.map((r) => r.id) }).then(setCheck).catch(() => setCheck(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, project.id, tick]);

  const toggle = (r: ReviewRow) => api.patch(`/resources/${r.id}`, { selected: !r.selected }).then(refs.reload).catch(fail);
  const keepOnly = (ids: string[]) => Promise.all(selected.filter((r) => !ids.includes(r.id)).map((r) => api.patch(`/resources/${r.id}`, { selected: false }))).then(refs.reload).catch(fail);
  const build = async () => {
    try {
      const out = await api.post<{ needsSplit?: { short: string[]; long: string[] } }>(`/projects/${project.id}/blueprints`, { resourceIds: selected.map((r) => r.id), instruction });
      if (out.needsSplit) setSplit(out.needsSplit);
      else kick();
    } catch (e) {
      fail(e);
    }
  };

  if (!data.data || !refs.data) return <div className="page center"><Spinner /></div>;
  const bp = data.data.current;
  const result = bp?.result;
  const last = data.data.history[0];
  const mixedFormats = split ?? (check && check.formats.short.length && check.formats.long.length ? check.formats : null);
  const sameAsCurrent = bp && selected.length === bp.resourceIds.length && selected.every((r) => bp.resourceIds.includes(r.id));
  const sources = data.data.sources;

  const Cite = ({ c }: { c: BlueprintCitation }) => {
    const src = sources[c.resourceId];
    if (!src) return <span className="cite off" title="This source was permanently deleted; the moment can no longer be opened.">{c.ref} · removed</span>;
    return (
      <button className={`cite ${c.supported ? '' : 'off'}`} title={`${src.name} at ${fmtTime(c.startS)}${c.supported ? '' : ' — no recognised evidence exactly here'}`} onClick={() => navigate(`${base}/review/${c.resourceId}?t=${c.startS}&q=${encodeURIComponent(c.quote)}`)}>
        <Play size={10} /> {c.ref} · {fmtTime(c.startS)}
      </button>
    );
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Insights</h1>
        <p className="grow">Combine references into one blueprint — a structure and a few techniques to build your own video on.</p>
      </div>
      <NeedsProvider>Building a blueprint uses an AI provider.</NeedsProvider>

      <section className="panel pad col gap-12" aria-label="References to combine">
        <div className="row between wrap">
          <b>References to combine</b>
          <span className="muted small">{selected.length ? `${selected.length} selected` : 'Tick one or more'}</span>
        </div>
        {rows.length === 0 ? (
          <p className="muted">No references yet. <Link to={`${base}/discover`}>Find some in Discover</Link> or add them in the <Link to={`${base}/library`}>Library</Link>.</p>
        ) : (
          <div className="ref-picks">
            {rows.map((r) => (
              <label key={r.id} className={`ref-pick ${r.selected ? 'on' : ''}`}>
                <input type="checkbox" checked={r.selected} onChange={() => toggle(r)} />
                <span className="grow truncate" title={r.name}>{r.name}</span>
                {r.format && <span className={`chip ${r.format === 'short' ? 'violet' : 'blue'}`}>{r.format === 'short' ? 'Short' : 'Long'}</span>}
                <span className={`chip ${r.analysis === 'current' ? 'ok' : r.analysis === 'stale' ? 'warn' : ''}`} title={isRecognised(r) ? '' : 'Needs recognition in Review first'}>
                  {r.analysis === 'current' ? 'Analysed' : r.analysis === 'stale' ? 'Out of date' : isRecognised(r) ? 'Not analysed' : 'Not recognised'}
                </span>
              </label>
            ))}
          </div>
        )}
        {mixedFormats ? (
          <Note kind="warn">
            <div className="col gap-4">
              <span>Short-form and long-form videos are structured differently, so they are not combined into one blueprint. Keep one kind:</span>
              <div className="row wrap">
                <button className="btn sm" onClick={() => keepOnly(mixedFormats.short)}>Use the {mixedFormats.short.length} short-form</button>
                <button className="btn sm" onClick={() => keepOnly(mixedFormats.long)}>Use the {mixedFormats.long.length} long-form</button>
              </div>
            </div>
          </Note>
        ) : check?.needsRecognition.length ? (
          <Note kind="warn">
            Not recognised yet: {check.needsRecognition.map((x, i) => (
              <span key={x.id}>{i ? ', ' : ''}<Link to={`${base}/review/${x.id}?tab=analysis`}>{x.name}</Link></span>
            ))}. Open {check.needsRecognition.length === 1 ? 'it' : 'each'} in Review and choose “Recognise and analyse”, or untick {check.needsRecognition.length === 1 ? 'it' : 'them'}.
          </Note>
        ) : null}
        <div className="row wrap">
          <input className="input grow" style={{ minInlineSize: 220 }} aria-label="Optional focus" placeholder="Optional focus — e.g. “the first three seconds”, “how they show the product”" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          <button className="btn primary" disabled={!selected.length || Boolean(job) || Boolean(mixedFormats) || Boolean(check?.needsRecognition.length)} onClick={build}>
            <Sparkles size={15} /> {selected.length > 1 ? `Combine ${selected.length} references` : 'Build blueprint'}
          </button>
        </div>
        {check && check.needsAnalysis > 0 && !mixedFormats && !check.needsRecognition.length && !job && (
          <p className="muted small">{check.needsAnalysis} of these {check.needsAnalysis === 1 ? 'has' : 'have'} not been analysed yet and will be analysed first (one AI call each). Finished analyses are reused.</p>
        )}
        <JobStrip job={job} />
        {last && last.status !== 'complete' && last.status !== 'processing' && !job && (
          <Note kind="warn">The last attempt {last.status === 'stopped' ? 'was stopped' : last.status === 'interrupted' ? 'was interrupted when the app closed' : `failed: ${last.error ?? 'unknown reason'}`}. {bp ? 'Your previous blueprint is still shown below.' : 'Nothing was saved.'}</Note>
        )}
      </section>

      {!result ? (
        <section className="panel grow">
          <Empty icon={<Lightbulb size={30} />} title="No blueprint yet">
            <p>Tick the references you want to learn from and build a blueprint. One reference becomes a reusable template; several are combined — a creator’s series into its shared formula, different sources into a new structure built from what works.</p>
            {data.data.legacyAnalysis && <p className="muted small">An analysis from an earlier version of the app exists for this project. Blueprints replace it.</p>}
          </Empty>
        </section>
      ) : (
        <div className="scroll grow col gap-12" style={{ paddingBlockEnd: 16 }}>
          <section className="panel pad col gap-8 blueprint-head">
            <div className="row wrap">
              <span className="chip violet">{result.setType === 'mixed' ? <GitBranch size={11} /> : <Layers size={11} />} {SET_LABEL[result.setType]}</span>
              <span className={`chip ${result.format === 'short' ? 'violet' : 'blue'}`}>{result.format === 'short' ? 'Short-form' : 'Long-form'}</span>
              <span className="muted small grow">Built {fmtDate(bp!.createdAt)}{!sameAsCurrent && selected.length ? ' · from a different selection than ticked above' : ''}</span>
              <button className="btn primary" onClick={() => setUsing(true)}>
                Use this blueprint <ArrowRight size={14} />
              </button>
            </div>
            <h2 style={{ fontSize: 18 }}>{result.summary}</h2>
            <div className="row wrap small muted">
              {result.refs.map((r) => (
                <Link key={r.key} to={`${base}/review/${r.resourceId}?tab=analysis`} className="ref-key" title="Open this reference’s own analysis">
                  <b>{r.key}</b> {sources[r.resourceId]?.name ?? r.name}
                  {r.creator ? ` · ${r.creator}` : ''}
                </Link>
              ))}
            </div>
          </section>

          <section className="panel pad col gap-8" aria-label="Structure">
            <span className="eyebrow">Structure</span>
            <ol className="bp-flow">
              {result.structure.map((b, i) => (
                <li key={i} style={{ flexGrow: Math.max(1, b.share ?? 1) }}>
                  <div className="bp-beat">
                    <div className="row between">
                      <b>{b.label}</b>
                      <span className="mono small muted">{b.seconds != null ? `${b.seconds}s` : b.share != null ? `${b.share}%` : ''}</span>
                    </div>
                    {b.share != null && (
                      <span className="bar" style={{ inlineSize: '100%' }}>
                        <i style={{ inlineSize: `${Math.min(100, b.share * 2)}%` }} />
                      </span>
                    )}
                    <span className="small" style={{ color: 'var(--violet-strong)', fontWeight: 600 }}>{b.purpose}</span>
                    <span className="small">{b.guidance}</span>
                    {b.citations.length > 0 && <span className="row wrap" style={{ gap: 4 }}>{b.citations.map((c, n) => <Cite key={n} c={c} />)}</span>}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="col gap-8" aria-label="Techniques">
            <span className="eyebrow" style={{ paddingInline: 4 }}>Techniques</span>
            <div className="bp-techs">
              {result.techniques.map((t, i) => (
                <article key={i} className="panel bp-tech">
                  <b>{t.name}</b>
                  <span>{t.howToUse}</span>
                  <span className="muted small">{t.why}</span>
                  {t.citations.length > 0 && <span className="row wrap" style={{ gap: 4, marginBlockStart: 'auto' }}>{t.citations.map((c, n) => <Cite key={n} c={c} />)}</span>}
                </article>
              ))}
            </div>
          </section>

          {(result.avoid.length > 0 || result.options.length > 0) && (
            <section className="bp-lists">
              {result.avoid.length > 0 && (
                <div className="panel pad col gap-4">
                  <span className="eyebrow"><Ban size={11} /> Avoid</span>
                  <ul>{result.avoid.map((a) => <li key={a}>{a}</li>)}</ul>
                </div>
              )}
              {result.options.length > 0 && (
                <div className="panel pad col gap-4">
                  <span className="eyebrow"><GitBranch size={11} /> Options — where the references differ</span>
                  <ul>{result.options.map((o) => <li key={o}>{o}</li>)}</ul>
                </div>
              )}
            </section>
          )}
          {result.limits && <p className="muted small" style={{ paddingInline: 4 }}>{result.limits}</p>}
        </div>
      )}

      {using && bp && <UseBlueprint blueprint={bp} onClose={() => setUsing(false)} />}
    </div>
  );
}

function UseBlueprint({ blueprint, onClose }: { blueprint: Blueprint; onClose: () => void }) {
  const { project, base } = useProject();
  const navigate = useNavigate();
  const { fail } = useToast();
  const plan = useData<{ videos: Video[] }>(`/projects/${project.id}/plan`);
  const [target, setTarget] = useState<string>('new');
  const [title, setTitle] = useState('');
  const videos = plan.data?.videos ?? [];
  const go = async () => {
    try {
      let id = target;
      if (target === 'new') {
        const out = await api.post<{ created: Video[] }>(`/projects/${project.id}/videos`, { title: title.trim() || 'New video', blueprintId: blueprint.id });
        id = out.created[0].id;
      } else await api.patch(`/videos/${id}`, { blueprintId: blueprint.id });
      navigate(`${base}/plan/${id}`);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Modal title="Use this blueprint" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go}>Open in Plan <ArrowRight size={14} /></button></>}>
      <p className="muted small">Directions for the video will be built on this structure and these techniques.</p>
      <div className="col gap-4" role="radiogroup" aria-label="Which video">
        <label className="check">
          <input type="radio" name="bp-target" checked={target === 'new'} onChange={() => setTarget('new')} /> A new video
        </label>
        {target === 'new' && <input className="input" data-autofocus="" style={{ marginInlineStart: 22, inlineSize: 'calc(100% - 22px)' }} placeholder="Working title" value={title} onChange={(e) => setTitle(e.target.value)} />}
        {videos.map((v) => (
          <label key={v.id} className="check">
            <input type="radio" name="bp-target" checked={target === v.id} onChange={() => setTarget(v.id)} /> {v.title}
            {v.blueprintId && v.blueprintId !== blueprint.id && <span className="muted small"> — replaces its current blueprint</span>}
          </label>
        ))}
      </div>
    </Modal>
  );
}
