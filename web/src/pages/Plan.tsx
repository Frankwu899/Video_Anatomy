import { ArrowDown, ArrowUp, Check, Clapperboard, Download, History, Layers, ListVideo, Pencil, Plus, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { fmtTime, type Blueprint, type Direction, type DirectionContent, type Job, type Series, type Shot, type Storyboard, type StoryboardVersion, type Video } from '../../../shared/types.ts';
import { api, fmtDate, useData } from '../api.ts';
import { JobStrip, NeedsProvider, useProject, useSystem } from '../App.tsx';
import { ConfirmDelete, Empty, InlineEdit, Menu, Modal, Note, Prompt, Spinner, useToast } from '../ui.tsx';

type PlanVideo = Video & { hasStoryboard: boolean; directionCount: number; savedVersions: number };
interface PlanData {
  series: Series[];
  videos: PlanVideo[];
}
interface VideoData {
  video: Video;
  blueprint: Blueprint | null;
  latestBlueprint: Blueprint | null;
  directions: Direction[];
  versions: StoryboardVersion[];
  review: { briefChangedAt: string | null; directionStale: boolean; storyboardStale: boolean };
}

const DIRECTION_FIELDS: [keyof Omit<DirectionContent, 'assumptions' | 'title'>, string][] = [
  ['premise', 'Premise'],
  ['opening', 'Opening'],
  ['execution', 'Execution'],
  ['borrowedMechanism', 'Borrowed mechanism'],
  ['constraints', 'Constraints'],
];

export function PlanPage() {
  const { project, tick, base } = useProject();
  const { videoId } = useParams();
  const navigate = useNavigate();
  const { toast, fail } = useToast();
  const plan = useData<PlanData>(`/projects/${project.id}/plan`, [tick]);
  const [dialog, setDialog] = useState<null | { kind: 'video' | 'series' | 'topics'; seriesId?: string | null } | { kind: 'delete'; type: 'series' | 'video'; id: string } | { kind: 'rename-series'; series: Series }>(null);

  const data = plan.data;
  useEffect(() => {
    if (data && !videoId && data.videos.length) navigate(`${base}/plan/${data.videos[0].id}`, { replace: true, state: history.state?.usr });
  }, [data, videoId, navigate]);

  if (!data) return <div className="page center"><Spinner /></div>;

  const addVideo = (title: string, seriesId: string | null) =>
    api.post<PlanData & { created: Video[] }>(`/projects/${project.id}/videos`, { title, seriesId }).then((out) => (plan.setData(out), navigate(`${base}/plan/${out.created[0].id}`))).catch(fail);

  const VideoLink = ({ v }: { v: PlanVideo }) => (
    <li className="row gap-4">
      <Link className="list-item" aria-current={v.id === videoId} to={`${base}/plan/${v.id}`}>
        <ListVideo size={15} />
        <span className="grow truncate">{v.title}</span>
        {v.savedVersions > 0 ? <span className="chip ok" title="Has a saved storyboard version">Sheet</span> : v.approvedDirectionId ? <span className="chip violet" title="Direction approved">Direction</span> : null}
      </Link>
      <Menu
        label={`Actions for ${v.title}`}
        items={[
          ...data.series.filter((s) => s.id !== v.seriesId).map((s) => ({ label: `Move into “${s.name}”`, onSelect: () => api.patch<PlanData>(`/videos/${v.id}`, { seriesId: s.id }).then(plan.setData).catch(fail) })),
          ...(v.seriesId ? [{ label: 'Make standalone', onSelect: () => api.patch<PlanData>(`/videos/${v.id}`, { seriesId: null }).then(plan.setData).catch(fail) }] : []),
          { label: 'Move to Trash…', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => setDialog({ kind: 'delete', type: 'video', id: v.id }) },
        ]}
      />
    </li>
  );
  const standalone = data.videos.filter((v) => !v.seriesId);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Plan</h1>
        <p className="grow">One new video at a time: choose a direction, then build the Storyboard Sheet. A Series is optional.</p>
      </div>
      <div className="split" style={{ gridTemplateColumns: '240px minmax(0, 1fr)' }}>
        <aside className="panel" aria-label="Planned videos">
          <div className="scroll grow" style={{ padding: 6 }}>
            <div className="eyebrow" style={{ padding: '6px 10px' }}>Videos</div>
            <ul className="list">
              {standalone.map((v) => <VideoLink key={v.id} v={v} />)}
              {standalone.length === 0 && <li className="muted small" style={{ padding: '4px 10px' }}>No standalone videos yet.</li>}
            </ul>
            {data.series.map((s) => (
              <div key={s.id} style={{ marginBlockStart: 10 }}>
                <div className="row" style={{ padding: '4px 4px 4px 10px' }}>
                  <Layers size={13} />
                  <span className="eyebrow grow truncate" title={s.premise}>{s.name}</span>
                  <Menu
                    label={`Actions for series ${s.name}`}
                    items={[
                      { label: 'Add a video', icon: <Plus size={14} />, onSelect: () => setDialog({ kind: 'video', seriesId: s.id }) },
                      { label: 'Suggest topics', icon: <Sparkles size={14} />, onSelect: () => setDialog({ kind: 'topics', seriesId: s.id }) },
                      { label: 'Rename / edit premise', icon: <Pencil size={14} />, onSelect: () => setDialog({ kind: 'rename-series', series: s }) },
                      { label: 'Delete series…', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => setDialog({ kind: 'delete', type: 'series', id: s.id }) },
                    ]}
                  />
                </div>
                <ul className="list">
                  {data.videos.filter((v) => v.seriesId === s.id).map((v) => <VideoLink key={v.id} v={v} />)}
                </ul>
              </div>
            ))}
          </div>
          <div className="col gap-4" style={{ padding: 6, borderBlockStart: '1px solid var(--line)' }}>
            <button className="list-item" onClick={() => setDialog({ kind: 'video', seriesId: null })}><Plus size={15} /> New video</button>
            <button className="list-item" onClick={() => setDialog({ kind: 'topics', seriesId: null })}><Sparkles size={15} /> Suggest topics</button>
            <button className="list-item" onClick={() => setDialog({ kind: 'series' })}><Layers size={15} /> New series</button>
          </div>
        </aside>

        {videoId && data.videos.some((v) => v.id === videoId) ? (
          <VideoPlan key={videoId} videoId={videoId} onChanged={plan.reload} />
        ) : (
          <section className="panel">
            <Empty icon={<ListVideo size={30} />} title="Plan a new video">
              <p>Start from your own idea, or let the references suggest topics. A topic says <i>which</i> video to make; a direction says <i>how</i>.</p>
              <div className="row">
                <button className="btn primary" onClick={() => setDialog({ kind: 'video', seriesId: null })}><Plus size={15} /> New video</button>
                <button className="btn" onClick={() => setDialog({ kind: 'topics', seriesId: null })}><Sparkles size={15} /> Suggest topics</button>
              </div>
            </Empty>
          </section>
        )}
      </div>

      {dialog?.kind === 'video' && <Prompt title="New video" label="Working title" confirm="Create" hint="This is the new video you plan to make — not a reference." onClose={() => setDialog(null)} onSubmit={(title) => addVideo(title || 'Untitled video', dialog.seriesId ?? null)} />}
      {dialog?.kind === 'series' && <SeriesDialog onClose={() => setDialog(null)} onSave={(name, premise) => api.post<PlanData>(`/projects/${project.id}/series`, { name, premise }).then(plan.setData).catch(fail)} />}
      {dialog?.kind === 'rename-series' && <SeriesDialog series={dialog.series} onClose={() => setDialog(null)} onSave={(name, premise) => api.patch<PlanData>(`/series/${dialog.series.id}`, { name, premise }).then(plan.setData).catch(fail)} />}
      {dialog?.kind === 'topics' && <TopicsDialog seriesId={dialog.seriesId ?? null} seriesName={data.series.find((s) => s.id === dialog.seriesId)?.name} onClose={() => setDialog(null)} onAdded={(out) => (plan.setData(out), toast('Added to the plan.'))} />}
      {dialog?.kind === 'delete' && <ConfirmDelete type={dialog.type} id={dialog.id} onClose={() => setDialog(null)} onDone={(note) => (toast('Moved to Trash.', note ?? 'Restore it from Trash at any time.'), dialog.id === videoId && navigate(`${base}/plan`), plan.reload())} />}
    </div>
  );
}

function SeriesDialog({ series, onSave, onClose }: { series?: Series; onSave: (name: string, premise: string) => void; onClose: () => void }) {
  const [name, setName] = useState(series?.name ?? '');
  const [premise, setPremise] = useState(series?.premise ?? '');
  return (
    <Modal title={series ? 'Edit series' : 'New series'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={() => (onSave(name.trim(), premise.trim()), onClose())}>Save</button></>}>
      <p className="muted small">A series groups several planned videos under a shared premise. It is optional — a single video never needs one.</p>
      <label className="field"><span>Name</span><input className="input" data-autofocus="" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Shared premise</span><textarea className="textarea" value={premise} onChange={(e) => setPremise(e.target.value)} placeholder="What the videos have in common" /></label>
    </Modal>
  );
}

function TopicsDialog({ seriesId, seriesName, onAdded, onClose }: { seriesId: string | null; seriesName?: string; onAdded: (out: PlanData) => void; onClose: () => void }) {
  const { project, stop, base } = useProject();
  const { fail } = useToast();
  const [instruction, setInstruction] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const topics = (job?.status === 'completed' ? (job.meta.topics as { title: string; topic: string; why: string }[]) : null) ?? null;

  useEffect(() => {
    if (!job || job.status !== 'processing') return;
    const timer = window.setTimeout(() => api.get<Job>(`/jobs/${job.id}`).then(setJob).catch(fail), 900);
    return () => window.clearTimeout(timer);
  }, [job, fail]);
  useEffect(() => {
    if (topics) setPicked(new Set(topics.map((_, i) => i)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  const start = () => api.post<{ job: Job }>(`/projects/${project.id}/topics/suggest`, { instruction, count: 4, seriesId }).then((r) => setJob(r.job)).catch(fail);
  const add = () => api.post<PlanData>(`/projects/${project.id}/videos`, { items: topics!.filter((_, i) => picked.has(i)), seriesId }).then((out) => (onAdded(out), onClose())).catch(fail);

  return (
    <Modal
      title={seriesName ? `Suggest topics for “${seriesName}”` : 'Suggest topics'}
      onClose={onClose}
      footer={topics ? <><button className="btn" onClick={() => setJob(null)}>Try again</button><button className="btn primary" disabled={!picked.size} onClick={add}>Add {picked.size} to the plan</button></> : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={job?.status === 'processing'} onClick={start}><Sparkles size={15} /> Suggest</button></>}
    >
      {!topics ? (
        <>
          <NeedsProvider>Topic suggestions use an AI provider. You can always add your own video instead.</NeedsProvider>
          <label className="field">
            <span>Anything to steer the suggestions? (optional)</span>
            <textarea className="textarea" data-autofocus="" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. focus on first-time buyers" />
            <small>Suggestions use your Brief and current analysis when they exist. They are a preview — nothing is added until you choose.</small>
          </label>
          {job?.status === 'processing' && <div className="row"><Spinner /> Thinking of topics… <button className="btn sm" onClick={() => stop(job.id)}>Stop</button></div>}
          {job && job.status !== 'processing' && job.status !== 'completed' && <Note kind="warn">{job.status === 'stopped' ? 'Stopped. Nothing was added.' : (job.error ?? 'That did not work.')}</Note>}
        </>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {topics.map((t, i) => (
            <li key={i}>
              <label className="check" style={{ alignItems: 'flex-start', padding: 8, border: '1px solid var(--line)', borderRadius: 10, background: '#fff', inlineSize: '100%' }}>
                <input type="checkbox" style={{ marginBlockStart: 3 }} checked={picked.has(i)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(i); else n.delete(i); return n; })} />
                <span className="col gap-4"><b>{t.title}</b><span>{t.topic}</span><span className="muted small">{t.why}</span></span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ---------- One planned video ----------

function VideoPlan({ videoId, onChanged }: { videoId: string; onChanged: () => void }) {
  const { tick, kick, jobFor, base } = useProject();
  const { status } = useSystem();
  const location = useLocation();
  const { toast, fail } = useToast();
  const data = useData<VideoData>(`/videos/${videoId}`, [tick]);
  const [instruction, setInstruction] = useState<string>((location.state as { instruction?: string } | null)?.instruction ?? '');
  const [dialog, setDialog] = useState<null | { kind: 'write' | 'edit' | 'refine'; direction?: Direction } | { kind: 'generate-sb' }>(null);
  const dirJob = jobFor('directions', videoId);
  const sbJob = jobFor('storyboard', videoId);

  const apply = (next: VideoData) => {
    data.setData(next);
    onChanged();
  };
  const d = data.data;
  if (data.error) return <section className="panel pad"><Note kind="bad">{data.error.message}</Note></section>;
  if (!d) return <section className="panel center"><Spinner /></section>;

  const { video, directions } = d;
  // Show the newest version of each direction; older versions stay in history.
  const latest = Object.values(directions.reduce<Record<string, Direction>>((acc, x) => ((!acc[x.lineageId] || acc[x.lineageId].version < x.version) && (acc[x.lineageId] = x), acc), {}));
  const approved = directions.find((x) => x.id === video.approvedDirectionId) ?? null;
  const noAi = status?.provider === 'none';

  return (
    <section className="scroll col gap-12" style={{ paddingBlockEnd: 16 }} aria-label="Planned video">
      <div className="panel pad col gap-4">
        <span className="eyebrow">New video</span>
        <InlineEdit label="video title" value={video.title} className="" onSave={(title) => title && api.patch(`/videos/${video.id}`, { title }).then(() => (data.reload(), onChanged())).catch(fail)} />
        <InlineEdit label="topic" multiline value={video.topic} placeholder="What this video covers, and for whom (optional)" onSave={(topic) => api.patch(`/videos/${video.id}`, { topic }).then(() => data.reload()).catch(fail)} />
      </div>

      <BlueprintBanner data={d} onChange={() => data.reload()} />

      {/* ----- Step 1: direction ----- */}
      <div className="row between wrap" style={{ paddingInline: 4 }}>
        <h2>1 · Direction</h2>
        <span className="muted small">{approved ? `Approved: “${approved.content.title}” v${approved.version}` : 'Compare, refine, then approve one version.'}</span>
      </div>
      <NeedsProvider>Generating directions uses an AI provider. You can write your own direction without it.</NeedsProvider>
      {d.review.directionStale && <Note kind="warn">The Brief changed after this direction was approved. Check it still fits — nothing was discarded.</Note>}
      <JobStrip job={dirJob} />
      <div className="panel pad row wrap">
        <input className="input grow" style={{ minInlineSize: 220 }} aria-label="Steer for new directions" placeholder="Optional steer — an idea, a tone, an insight to build on" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        <button className="btn primary" disabled={Boolean(dirJob) || noAi} onClick={() => api.post(`/videos/${video.id}/directions/generate`, { instruction }).then(kick).catch(fail)}>
          <Sparkles size={15} /> {latest.length ? 'Two more directions' : 'Develop two directions'}
        </button>
        <button className="btn" onClick={() => setDialog({ kind: 'write' })}><Pencil size={15} /> Write my own</button>
      </div>
      {latest.length > 0 && (
        <div className="dir-grid">
          {latest.map((dir) => {
            const isApproved = approved?.id === dir.id;
            const olderApproved = approved && approved.lineageId === dir.lineageId && !isApproved;
            return (
              <article key={dir.id} className={`panel direction ${isApproved ? 'approved' : ''}`}>
                <div className="row top">
                  <h2 className="grow">{dir.content.title}</h2>
                  <span className="chip" title={dir.origin === 'ai' ? 'Drafted by the assistant' : 'Written or edited by you'}>v{dir.version}</span>
                  {isApproved && <span className="chip violet"><Check size={11} /> Approved</span>}
                </div>
                {olderApproved && <Note kind="plain">You approved v{approved!.version}. This newer version is not approved yet.</Note>}
                <dl>
                  {DIRECTION_FIELDS.filter(([k]) => dir.content[k]).map(([k, label]) => (
                    <div key={k}><dt>{label}</dt><dd>{dir.content[k]}</dd></div>
                  ))}
                </dl>
                {((dir.content.usesBeats?.length ?? 0) > 0 || (dir.content.usesTechniques?.length ?? 0) > 0) && (
                  <div className="row wrap small" style={{ gap: 4 }}>
                    <span className="muted">Uses</span>
                    {dir.content.usesBeats?.map((b) => <span key={`b-${b}`} className="chip blue">{b}</span>)}
                    {dir.content.usesTechniques?.map((t) => <span key={`t-${t}`} className="chip violet">{t}</span>)}
                  </div>
                )}
                {dir.content.assumptions.length > 0 && (
                  <Note kind="warn">
                    <b>Assumes</b>
                    <ul style={{ margin: 0, paddingInlineStart: 16 }}>{dir.content.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
                  </Note>
                )}
                <div className="row wrap" style={{ marginBlockStart: 'auto' }}>
                  {isApproved ? (
                    <button className="btn sm" onClick={() => api.post<VideoData>(`/videos/${video.id}/unapprove`).then(apply).catch(fail)}>Remove approval</button>
                  ) : (
                    <button className="btn sm primary" onClick={() => api.post<VideoData>(`/directions/${dir.id}/approve`).then((n) => (apply(n), toast(`Approved “${dir.content.title}” v${dir.version}.`))).catch(fail)}>
                      <Check size={13} /> Approve this version
                    </button>
                  )}
                  <button className="btn sm" disabled={noAi || Boolean(dirJob)} onClick={() => setDialog({ kind: 'refine', direction: dir })}><Wand2 size={13} /> Refine</button>
                  <button className="btn sm" onClick={() => setDialog({ kind: 'edit', direction: dir })}><Pencil size={13} /> Edit</button>
                  {!isApproved && <button className="btn ghost sm danger" onClick={() => api.del<VideoData>(`/directions/${dir.id}`).then(apply).catch(fail)}>Remove</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ----- Step 2: storyboard ----- */}
      <div className="row between wrap" style={{ paddingInline: 4, marginBlockStart: 6 }}>
        <h2>2 · Storyboard Sheet</h2>
        {video.storyboard && <span className="muted small">One row per planned shot. Times are for the new video.</span>}
      </div>
      {d.review.storyboardStale && <Note kind="warn">The Brief changed after this storyboard was written. Review it, or regenerate — your edited rows are kept either way.</Note>}
      <JobStrip job={sbJob} />
      {!video.storyboard ? (
        <div className="panel">
          <Empty icon={<Clapperboard size={28} />} title={approved ? 'Turn the approved direction into shots' : 'Approve a direction to generate the sheet'}>
            <p>{approved ? 'You will choose duration and format first. You can also start with an empty sheet and write it yourself.' : 'Approval tells the storyboard which version to follow. Prefer to write it by hand? Start a blank sheet.'}</p>
            <div className="row">
              <button className="btn primary" disabled={!approved || noAi || Boolean(sbJob)} onClick={() => setDialog({ kind: 'generate-sb' })}><Sparkles size={15} /> Generate storyboard</button>
              <button className="btn" onClick={() => api.post<VideoData>(`/videos/${video.id}/storyboard/blank`).then(apply).catch(fail)}>Start blank</button>
            </div>
          </Empty>
        </div>
      ) : (
        <StoryboardEditor key={video.id} data={d} approved={approved} canGenerate={Boolean(approved) && !noAi && !sbJob} onGenerate={() => setDialog({ kind: 'generate-sb' })} onChange={apply} />
      )}

      {(dialog?.kind === 'write' || dialog?.kind === 'edit') && (
        <DirectionForm
          initial={dialog.direction?.content}
          title={dialog.kind === 'write' ? 'Write a direction' : `Edit “${dialog.direction!.content.title}”`}
          note={dialog.kind === 'edit' ? 'Saving creates a new version. An approval stays with the version it was given to.' : undefined}
          onClose={() => setDialog(null)}
          onSave={(content) => (dialog.direction ? api.patch<VideoData>(`/directions/${dialog.direction.id}`, content) : api.post<VideoData>(`/videos/${video.id}/directions`, content)).then(apply).catch(fail)}
        />
      )}
      {dialog?.kind === 'refine' && (
        <Prompt title={`Refine “${dialog.direction!.content.title}”`} label="What should change?" multiline confirm="Refine" hint="Creates a new version. The current one is kept." onClose={() => setDialog(null)} onSubmit={(text) => (text ? api.post(`/directions/${dialog.direction!.id}/refine`, { instruction: text }).then(kick).catch(fail) : undefined)} />
      )}
      {dialog?.kind === 'generate-sb' && approved && <GenerateStoryboard video={video} direction={approved} onClose={() => setDialog(null)} onStarted={kick} />}
    </section>
  );
}

function DirectionForm({ initial, title, note, onSave, onClose }: { initial?: DirectionContent; title: string; note?: string; onSave: (c: DirectionContent) => void; onClose: () => void }) {
  const [c, setC] = useState<DirectionContent>(initial ?? { title: '', premise: '', opening: '', execution: '', borrowedMechanism: '', constraints: '', assumptions: [] });
  const set = (k: keyof DirectionContent, v: string) => setC((x) => ({ ...x, [k]: v }));
  return (
    <Modal title={title} wide guard onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!c.title.trim() || !c.premise.trim()} onClick={() => (onSave(c), onClose())}>Save</button></>}>
      {note && <Note kind="plain">{note}</Note>}
      <label className="field"><span>Name</span><input className="input" data-autofocus="" value={c.title} onChange={(e) => set('title', e.target.value)} /></label>
      {DIRECTION_FIELDS.map(([k, label]) => (
        <label key={k} className="field"><span>{label}{k === 'premise' ? '' : ' (optional)'}</span><textarea className="textarea" rows={2} value={c[k]} onChange={(e) => set(k, e.target.value)} /></label>
      ))}
    </Modal>
  );
}

function GenerateStoryboard({ video, direction, onClose, onStarted }: { video: Video; direction: Direction; onClose: () => void; onStarted: () => void }) {
  const { project, base } = useProject();
  const { fail } = useToast();
  const fields = project.brief.fields;
  const guess = Number(/(\d+)\s*(s|sec)/i.exec(fields.format?.value ?? '')?.[1]) || 30;
  const [duration, setDuration] = useState(video.storyboard?.shots.at(-1)?.endS ?? guess);
  const [aspect, setAspect] = useState<Storyboard['aspect']>(video.storyboard?.aspect ?? (/16:9|horizontal|landscape/i.test(fields.format?.value ?? '') ? '16:9' : '9:16'));
  const [language, setLanguage] = useState('English');
  const [instruction, setInstruction] = useState('');
  const [keepEdited, setKeepEdited] = useState(true);
  const edited = video.storyboard?.shots.filter((s) => s.edited).length ?? 0;
  const generic = !fields.brand && !fields.product && !fields.objective;
  const gaps = [...direction.content.assumptions, ...(!fields.productFacts && !generic ? ['No product facts adopted — the sheet will use placeholders rather than invent claims.'] : [])];
  const start = () => api.post(`/videos/${video.id}/storyboard/generate`, { targetDurationS: duration, aspect, language, instruction, keepEdited }).then(() => (onStarted(), onClose())).catch(fail);

  return (
    <Modal title="Generate the Storyboard Sheet" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={start}><Sparkles size={15} /> Generate</button></>}>
      <p>From the approved direction <b>“{direction.content.title}” v{direction.version}</b>. Only the decisions this sheet needs:</p>
      <div className="row wrap">
        <label className="field" style={{ inlineSize: 120 }}><span>Duration (seconds)</span><input className="input" type="number" min={5} max={600} value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></label>
        <label className="field" style={{ inlineSize: 150 }}>
          <span>Aspect ratio</span>
          <select className="select" value={aspect} onChange={(e) => setAspect(e.target.value as Storyboard['aspect'])}>
            <option value="9:16">9:16 vertical</option>
            <option value="16:9">16:9 horizontal</option>
            <option value="1:1">1:1 square</option>
          </select>
        </label>
        <label className="field grow" style={{ minInlineSize: 120 }}><span>Dialogue language</span><input className="input" value={language} onChange={(e) => setLanguage(e.target.value)} /></label>
      </div>
      <label className="field"><span>Anything else? (optional)</span><textarea className="textarea" rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. no on-camera talent, product shots only" /></label>
      {generic ? (
        <Note kind="warn"><b>This will be a generic, reference-led sheet.</b> No brand or product context is adopted, so it is labelled as generic and uses placeholders instead of product facts. Add context in the Brief for a tailored plan.</Note>
      ) : gaps.length > 0 ? (
        <Note kind="warn"><b>Open assumptions carried into the sheet</b><ul style={{ margin: 0, paddingInlineStart: 16 }}>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></Note>
      ) : null}
      {video.storyboard && (
        <>
          <label className="check"><input type="checkbox" checked={keepEdited} onChange={(e) => setKeepEdited(e.target.checked)} /> Keep the {edited} row{edited === 1 ? '' : 's'} I edited exactly as they are</label>
          <p className="muted small">Your current working copy is saved as a version first, so nothing is lost.</p>
        </>
      )}
    </Modal>
  );
}

const COLS: { key: keyof Shot; label: string; width: number }[] = [
  { key: 'framing', label: 'Framing / Camera', width: 150 },
  { key: 'visual', label: 'Visual / Action', width: 220 },
  { key: 'dialogue', label: 'Dialogue / VO', width: 210 },
  { key: 'onScreenText', label: 'On-screen Text', width: 150 },
  { key: 'audio', label: 'Music / SFX', width: 140 },
  { key: 'notes', label: 'Production Notes', width: 180 },
];

function StoryboardEditor({ data, approved, canGenerate, onGenerate, onChange }: { data: VideoData; approved: Direction | null; canGenerate: boolean; onGenerate: () => void; onChange: (next: VideoData) => void }) {
  const { video, versions } = data;
  const { base: projectPath } = useProject();
  const navigate = useNavigate();
  const { toast, fail } = useToast();
  const [sb, setSb] = useState<Storyboard>(video.storyboard!);
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'conflict'>('saved');
  const base = useRef(video.storyboard!.updatedAt);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<{ sb: Storyboard; renumber: boolean } | null>(null);
  const [naming, setNaming] = useState<'save' | 'export' | null>(null);

  // Adopt a newer server copy (regeneration, restore) when nothing local is waiting to be saved.
  useEffect(() => {
    if (video.storyboard && video.storyboard.updatedAt !== base.current && !pending.current) {
      base.current = video.storyboard.updatedAt;
      setSb(video.storyboard);
      setState('saved');
    }
  }, [video.storyboard]);

  const flush = async () => {
    window.clearTimeout(timer.current);
    const job = pending.current;
    if (!job) return true;
    pending.current = null;
    setState('saving');
    try {
      const next = await api.put<VideoData>(`/videos/${video.id}/storyboard`, { brief: job.sb.brief, shots: job.sb.shots, aspect: job.sb.aspect, base: base.current, renumber: job.renumber });
      base.current = next.video.storyboard!.updatedAt;
      if (job.renumber) setSb(next.video.storyboard!);
      if (!pending.current) setState('saved');
      onChange(next);
      return true;
    } catch (e) {
      setState('conflict');
      fail(e);
      return false;
    }
  };
  useEffect(() => () => void flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Every edit is saved to the working copy automatically; "Save version" makes an immutable snapshot.
  const edit = (next: Storyboard, renumber = false) => {
    setSb(next);
    setState('dirty');
    pending.current = { sb: next, renumber: renumber || Boolean(pending.current?.renumber) };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, renumber ? 0 : 700);
  };
  const setShot = (i: number, patch: Partial<Shot>) => edit({ ...sb, shots: sb.shots.map((s, n) => (n === i ? { ...s, ...patch, edited: true } : s)) });
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= sb.shots.length) return;
    // Reorder, keep each shot's length, and re-flow the times from zero.
    const reordered = [...sb.shots];
    [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
    let cursor = 0;
    const shots = reordered.map((s) => {
      const length = s.endS - s.startS;
      const out = { ...s, startS: cursor, endS: cursor + length, edited: true };
      cursor += length;
      return out;
    });
    edit({ ...sb, shots }, true);
  };
  const addShot = () => {
    const last = sb.shots.at(-1);
    const start = last?.endS ?? 0;
    edit({ ...sb, shots: [...sb.shots, { id: 'new', startS: start, endS: start + 3, framing: '', visual: '', dialogue: '', onScreenText: '', audio: '', notes: '', edited: true }] }, true);
  };
  const removeShot = (i: number) => edit({ ...sb, shots: sb.shots.filter((_, n) => n !== i) }, true);
  const setBrief = (k: keyof Storyboard['brief'], v: string) => edit({ ...sb, brief: { ...sb.brief, [k]: v } });

  const latest = versions[0];
  const saveVersion = async (label: string) => {
    if (!(await flush())) return null;
    try {
      const next = await api.post<VideoData>(`/videos/${video.id}/storyboard/versions`, { label });
      onChange(next);
      toast(`Saved as version ${next.versions[0].version}.`);
      return next.versions[0];
    } catch (e) {
      fail(e);
      return null;
    }
  };
  const exportCsv = (v: StoryboardVersion) => {
    window.location.href = `/api/storyboard-versions/${v.id}/csv`;
    toast(`Exporting version ${v.version} as CSV.`, 'The file matches that saved version exactly.');
  };
  const dirty = video.storyboardDirty || state !== 'saved';
  const total = sb.shots.at(-1)?.endS ?? 0;

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="panel-head" style={{ flexWrap: 'wrap' }}>
        <span className={`chip ${sb.mode === 'generic' ? 'warn' : 'ok'}`} title={sb.mode === 'generic' ? 'Reference-led plan, not tailored to confirmed brand or product context.' : 'Uses your adopted Brief.'}>{sb.mode === 'generic' ? 'Generic plan' : 'Tailored plan'}</span>
        <span className="muted small grow">
          {sb.shots.length} shots · {fmtTime(total)} · {sb.aspect} ·{' '}
          <span aria-live="polite">{state === 'saving' ? 'Saving…' : state === 'dirty' ? 'Editing…' : state === 'conflict' ? 'Not saved — reload' : dirty ? 'Working copy saved · not yet a version' : `Matches version ${latest?.version ?? '—'}`}</span>
        </span>
        <button className="btn sm" disabled={!canGenerate} onClick={() => flush().then((ok) => ok && onGenerate())} title={approved ? 'Regenerate from the approved direction. Edited rows can be kept.' : 'Approve a direction first'}><Sparkles size={13} /> Regenerate</button>
        {versions.length > 0 && (
          <Menu
            className="btn sm"
            label="Saved versions"
            items={versions.slice(0, 8).flatMap((v) => [
              { label: `Export v${v.version} as CSV${v.label ? ` — ${v.label}` : ''}`, icon: <Download size={13} />, onSelect: () => exportCsv(v) },
              { label: `Restore v${v.version} (${fmtDate(v.createdAt)})`, icon: <History size={13} />, onSelect: () => flush().then(() => api.post<VideoData>(`/storyboard-versions/${v.id}/restore`)).then((n) => (onChange(n), toast(`Version ${v.version} restored to the working copy.`, 'Unsaved changes were kept as their own version first.'))).catch(fail) },
            ])}
          >
            <History size={13} /> Versions ({versions.length})
          </Menu>
        )}
        <button className="btn sm" disabled={!dirty} onClick={() => setNaming('save')}><Save size={13} /> Save version</button>
        <button className="btn sm primary" onClick={() => (dirty || !latest ? setNaming('export') : exportCsv(latest))} title="CSV is exported from a saved version, so the file always matches what was saved."><Download size={13} /> Export CSV</button>
      </div>

      <div className="panel-body col gap-4" style={{ borderBlockEnd: '1px solid var(--line)' }}>
        <span className="eyebrow">Production brief</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '6px 16px' }}>
          {([['intent', 'Intent & intended effect'], ['audience', 'Audience & purpose'], ['format', 'Format & duration'], ['constraints', 'Execution & claim constraints']] as const).map(([k, label]) => (
            <label key={k} className="field sheet">
              <span>{label}</span>
              <textarea rows={1} value={sb.brief[k]} placeholder="—" onChange={(e) => setBrief(k, e.target.value)} />
            </label>
          ))}
        </div>
        {sb.brief.assumptions.length > 0 && <Note kind="warn"><b>This plan assumes:</b> {sb.brief.assumptions.join(' · ')}</Note>}
      </div>

      <div className="table-wrap" role="region" aria-label="Storyboard Sheet" tabIndex={0} style={{ maxBlockSize: '70dvh' }}>
        <table className="table sheet" style={{ minInlineSize: 1180 }}>
          <thead>
            <tr>
              <th>Shot</th>
              <th title="Planned position in the new video — not a reference timestamp">Start–end (s)</th>
              {COLS.map((c) => <th key={c.key} style={{ minInlineSize: c.width }}>{c.label}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {sb.shots.map((s, i) => (
              <tr key={`${s.id}-${i}`}>
                <td className={`shot-id ${s.edited ? 'edited' : ''}`} title={s.edited ? 'Edited by you — kept when regenerating' : undefined}>{s.id === 'new' ? '…' : s.id}</td>
                <td data-label="Start–end (s)">
                  <div className="row gap-4">
                    <input className="t" type="number" step={0.5} min={0} aria-label={`${s.id} start seconds`} value={s.startS} onChange={(e) => setShot(i, { startS: Number(e.target.value) })} />
                    <input className="t" type="number" step={0.5} min={0} aria-label={`${s.id} end seconds`} value={s.endS} onChange={(e) => setShot(i, { endS: Number(e.target.value) })} />
                  </div>
                </td>
                {COLS.map((c) => (
                  <td key={c.key} data-label={c.label}>
                    <textarea rows={1} aria-label={`${s.id} ${c.label}`} value={String(s[c.key] ?? '')} placeholder={c.key === 'dialogue' ? 'No dialogue' : ''} onChange={(e) => setShot(i, { [c.key]: e.target.value })} />
                  </td>
                ))}
                <td>
                  <div className="row gap-4">
                    <button className="btn ghost icon sm" aria-label={`Move ${s.id} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                    <button className="btn ghost icon sm" aria-label={`Move ${s.id} down`} disabled={i === sb.shots.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                    <button className="btn ghost icon sm danger" aria-label={`Remove ${s.id}`} disabled={sb.shots.length === 1} onClick={() => removeShot(i)}><Trash2 size={13} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row wrap" style={{ padding: '8px 12px' }}>
        <button className="btn sm" onClick={addShot}><Plus size={13} /> Add shot</button>
        <button className="btn ghost sm" onClick={() => edit({ ...sb }, true)} title="Make the shots contiguous from 0 and renumber them">Tidy timing</button>
        <span className="grow" />
        {latest && <button className="btn sm" onClick={() => navigate(`${projectPath}/produce/${video.id}`)}><Clapperboard size={13} /> Optional: make a draft video</button>}
      </div>

      {naming && (
        <Prompt
          title={naming === 'export' ? 'Save a version, then export' : 'Save version'}
          label="Label (optional)"
          confirm={naming === 'export' ? 'Save & export CSV' : 'Save version'}
          hint={naming === 'export' ? 'CSV is always exported from a saved version so the file matches it exactly.' : 'A version is a snapshot you can return to or export later.'}
          onClose={() => setNaming(null)}
          onSubmit={async (label) => {
            const v = await saveVersion(label);
            if (v && naming === 'export') exportCsv(v);
          }}
        />
      )}
    </div>
  );
}

function BlueprintBanner({ data, onChange }: { data: VideoData; onChange: () => void }) {
  const { base } = useProject();
  const { fail } = useToast();
  const { video, blueprint, latestBlueprint } = data;
  const attach = (id: string | null) => api.patch(`/videos/${video.id}`, { blueprintId: id }).then(onChange).catch(fail);
  if (blueprint?.result)
    return (
      <div className="note plain" style={{ alignItems: 'center' }}>
        <Layers size={15} />
        <div className="grow col" style={{ gap: 2 }}>
          <span>
            <b>Planned from a blueprint:</b> {blueprint.result.summary}
          </span>
          <span className="small muted">
            {blueprint.result.structure.map((b) => b.label).join(' → ')} · {blueprint.result.techniques.length} techniques
          </span>
        </div>
        <Link className="btn sm" to={`${base}/insights`}>View</Link>
        {latestBlueprint && latestBlueprint.id !== blueprint.id && <button className="btn sm" onClick={() => attach(latestBlueprint.id)}>Use the newest</button>}
        <button className="btn ghost sm" onClick={() => attach(null)}>Detach</button>
      </div>
    );
  if (latestBlueprint?.result)
    return (
      <div className="note plain" style={{ alignItems: 'center' }}>
        <Layers size={15} />
        <span className="grow">A blueprint from Insights is available: {latestBlueprint.result.summary}</span>
        <button className="btn sm primary" onClick={() => attach(latestBlueprint.id)}>Plan from it</button>
      </div>
    );
  return null;
}
