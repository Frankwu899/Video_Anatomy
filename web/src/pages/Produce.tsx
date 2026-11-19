import { Clapperboard, Download, Film, Image as ImageIcon, Music, Scissors, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { fmtTime, type Draft, type Generation, type Resource, type Shot, type StoryboardVersion, type Video } from '../../../shared/types.ts';
import { api, fmtDate, useData } from '../api.ts';
import { JobStrip, useProject, useSystem } from '../App.tsx';
import { Empty, Modal, Note, Spinner, useToast } from '../ui.tsx';

interface ProductionData {
  video: Video;
  versions: StoryboardVersion[];
  assets: Resource[];
  generations: Generation[];
  drafts: Draft[];
  capabilities: { render: boolean; burnText: boolean; generation: 'higgsfield' | 'demo' | 'not_connected'; generationModel: string; planner: 'openai' | 'mock' | 'rules' };
}

const KIND_ICON = { video: Film, image: ImageIcon, audio: Music } as Record<string, typeof Film>;

export function ProducePage() {
  const { project, tick, base } = useProject();
  const { videoId } = useParams();
  const navigate = useNavigate();
  const plan = useData<{ videos: (Video & { savedVersions: number })[] }>(`/projects/${project.id}/plan`, [tick]);
  const videos = plan.data?.videos ?? [];

  useEffect(() => {
    if (!videoId && videos.length) navigate(`${base}/produce/${(videos.find((v) => v.savedVersions > 0) ?? videos[0]).id}`, { replace: true });
  }, [videoId, videos, navigate]);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Produce</h1>
        <span className="chip">Optional</span>
        <p className="grow">Turn a saved storyboard into a watchable draft. Your storyboard and CSV never depend on this step.</p>
        {videos.length > 0 && (
          <select className="select" style={{ inlineSize: 'auto', maxInlineSize: 280 }} aria-label="Planned video" value={videoId ?? ''} onChange={(e) => navigate(`${base}/produce/${e.target.value}`)}>
            {videos.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
          </select>
        )}
      </div>
      {!plan.data ? (
        <div className="center grow"><Spinner /></div>
      ) : videos.length === 0 ? (
        <section className="panel grow">
          <Empty icon={<Clapperboard size={30} />} title="Nothing to produce yet">
            <p>Plan a video and save a storyboard version first. A draft is always built from one saved version.</p>
            <Link className="btn primary" to={`${base}/plan`}>Go to Plan</Link>
          </Empty>
        </section>
      ) : videoId ? (
        <Production key={videoId} videoId={videoId} />
      ) : null}
    </div>
  );
}

function Production({ videoId }: { videoId: string }) {
  const { tick, kick, jobs, base } = useProject();
  const { openSettings } = useSystem();
  const { toast, fail } = useToast();
  const data = useData<ProductionData>(`/videos/${videoId}/production`, [tick]);
  const [versionId, setVersionId] = useState('');
  const [generating, setGenerating] = useState<Shot | null>(null);
  const [revising, setRevising] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<Draft | null>(null);

  const d = data.data;
  useEffect(() => {
    if (d && !d.versions.some((v) => v.id === versionId)) setVersionId(d.versions[0]?.id ?? '');
  }, [d, versionId]);

  if (data.error) return <Note kind="bad">{data.error.message}</Note>;
  if (!d) return <div className="center grow"><Spinner /></div>;

  const version = d.versions.find((v) => v.id === versionId);
  if (!version)
    return (
      <section className="panel grow">
        <Empty icon={<Clapperboard size={30} />} title="Save a storyboard version first">
          <p>Drafts and generated clips are tied to one saved version of the storyboard, so later edits never make an old preview look current.</p>
          <Link className="btn primary" to={`${base}/plan/${videoId}`}>Open the storyboard</Link>
        </Empty>
      </section>
    );

  const latestVersion = d.versions[0];
  const visual = d.assets.filter((a) => a.kind !== 'audio');
  const draftJobs = jobs.filter((j) => j.status === 'processing' && (j.type === 'draft' || j.type === 'generation') && (d.drafts.some((x) => x.id === j.targetId) || d.generations.some((x) => x.id === j.targetId)));
  const busyDraft = draftJobs.some((j) => j.type === 'draft');
  const assetFor = (shot: Shot) => d.assets.find((a) => a.source.shotId === shot.id && a.source.storyboardVersionId === version.id) ?? d.assets.find((a) => a.name.toLowerCase().includes(shot.id.toLowerCase()));
  const assemble = () => api.post(`/videos/${videoId}/drafts`, { storyboardVersionId: version.id }).then(kick).catch(fail);
  const revise = (draft: Draft) => api.post(`/drafts/${draft.id}/revise`, { instruction: revising[draft.id] }).then(() => (setRevising((r) => ({ ...r, [draft.id]: '' })), kick())).catch(fail);
  const cap = d.capabilities;

  return (
    <>
      {!cap.render && <Note kind="warn">ffmpeg was not found, so drafts cannot be rendered on this computer. The storyboard and CSV export are unaffected.</Note>}
      {draftJobs.map((j) => <JobStrip key={j.id} job={j} />)}
      <div className="split" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.15fr)' }}>
        <section className="panel" aria-label="Plan and material">
          <div className="panel-head" style={{ flexWrap: 'wrap' }}>
            <h2 className="grow">Plan &amp; material</h2>
            <select className="select" style={{ inlineSize: 'auto' }} aria-label="Saved storyboard version" value={versionId} onChange={(e) => setVersionId(e.target.value)}>
              {d.versions.map((v) => <option key={v.id} value={v.id}>Version {v.version}{v.label ? ` — ${v.label}` : ''}</option>)}
            </select>
          </div>
          <div className="scroll grow panel-body col gap-12">
            {(d.video.storyboardDirty || version.id !== latestVersion.id) && (
              <Note kind="plain">
                {version.id !== latestVersion.id ? `You are working from version ${version.version}; version ${latestVersion.version} is newer.` : 'The working storyboard has changes that are not in a saved version yet.'} Drafts follow the version selected here.
              </Note>
            )}
            <div className="row between wrap">
              <h3>Eligible footage ({d.assets.length})</h3>
              <Link className="small" to={`${base}/library`}>Manage in Library</Link>
            </div>
            {d.assets.length === 0 ? (
              <p className="muted small">Nothing is marked for production use. Upload footage into <b>Production Assets</b>, or generate clips below. References are never used as footage unless you mark them.</p>
            ) : (
              <ul className="list" style={{ gap: 2 }}>
                {d.assets.map((a) => {
                  const Icon = KIND_ICON[a.kind] ?? Film;
                  return (
                    <li key={a.id} className="row small" style={{ padding: '3px 2px' }}>
                      <Icon size={14} />
                      <span className="grow truncate">{a.name}</span>
                      {a.origin === 'generated' && <span className="chip violet">AI-generated</span>}
                      <span className="muted mono">{a.duration ? fmtTime(a.duration) : '—'}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            <hr className="divider" />
            <div className="row between wrap">
              <h3>Shots in version {version.version}</h3>
              <span className="muted small">Generate only the shots you are missing.</span>
            </div>
            <ul className="list" style={{ gap: 6 }}>
              {version.storyboard.shots.map((shot) => {
                const asset = assetFor(shot);
                const gen = d.generations.find((g) => g.shotId === shot.id && g.storyboardVersionId === version.id);
                return (
                  <li key={shot.id} className="row top" style={{ padding: '7px 9px', border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }}>
                    <b style={{ inlineSize: 34 }}>{shot.id}</b>
                    <div className="grow col gap-4">
                      <span>{shot.visual || <span className="muted">No visual described</span>}</span>
                      <span className="muted small">
                        {fmtTime(shot.startS)}–{fmtTime(shot.endS)} ·{' '}
                        {asset ? <span style={{ color: 'var(--ok)' }}>likely match: {asset.name}</span> : visual.length ? 'the agent will pick from the remaining footage' : 'no footage — would render as a placeholder'}
                      </span>
                      {gen && gen.status !== 'completed' && gen.status !== 'processing' && <span className="small" style={{ color: 'var(--bad)' }}>Generation {gen.status}: {gen.error ?? 'no clip was produced'}</span>}
                    </div>
                    <button className="btn sm" disabled={gen?.status === 'processing'} onClick={() => setGenerating(shot)} title="Generate a clip for this shot">
                      {gen?.status === 'processing' ? <Spinner /> : <Sparkles size={13} />} Generate
                    </button>
                  </li>
                );
              })}
            </ul>
            {cap.generation === 'not_connected' && (
              <Note kind="plain">
                <div className="row between wrap">
                  <span>Video generation is not connected. You can still assemble a draft from your own footage.</span>
                  <button className="btn sm" onClick={openSettings}>Connect Higgsfield</button>
                </div>
              </Note>
            )}
          </div>
        </section>

        <section className="panel" aria-label="Drafts">
          <div className="panel-head" style={{ flexWrap: 'wrap' }}>
            <h2 className="grow">Agent-edited drafts</h2>
            <button className="btn primary" disabled={!cap.render || busyDraft} onClick={assemble} title="Uses the eligible footage that already exists. Does not generate anything.">
              <Scissors size={15} /> Assemble draft from version {version.version}
            </button>
          </div>
          <div className="scroll grow panel-body col gap-12">
            <p className="muted small">
              The editing agent matches eligible footage to each shot, trims and orders it, adds planned on-screen text{cap.burnText ? '' : ' (not available on this computer)'}, and renders a draft. Assembling never starts paid generation.
              {cap.planner === 'rules' ? ' No AI provider is configured, so built-in rules plan the edit.' : cap.planner === 'mock' ? ' Demo mode plans with built-in rules.' : ' Planning uses your AI provider; rendering runs on this computer.'}
            </p>
            {d.drafts.length === 0 ? (
              <Empty icon={<Clapperboard size={28} />} title="No draft yet">
                <p>A draft is a preview for discussing pacing and intent — not a finished advertisement.</p>
              </Empty>
            ) : (
              d.drafts.map((draft) => {
                const v = d.versions.find((x) => x.id === draft.storyboardVersionId);
                const stale = v && v.id !== latestVersion.id;
                return (
                  <article key={draft.id} className="draft col" style={{ border: '1px solid var(--line-strong)', borderRadius: 12, padding: 12, background: '#fff' }}>
                    <div className="row wrap">
                      <b>Draft v{draft.version}</b>
                      <span className="stamp">Preview · not a final ad · not evidence</span>
                      <span className="grow" />
                      <span className={`chip ${stale ? 'warn' : ''}`} title={stale ? 'The storyboard has a newer saved version. This draft still reflects the older plan.' : undefined}>
                        from storyboard v{v?.version ?? '?'}{stale ? ' · plan has changed since' : ''}
                      </span>
                      <span className="muted small">{fmtDate(draft.createdAt)}</span>
                    </div>
                    {draft.instruction && <span className="small"><b>Revision request:</b> {draft.instruction}</span>}
                    {draft.status === 'processing' ? (
                      <div className="row muted"><Spinner /> Working…</div>
                    ) : draft.status !== 'completed' ? (
                      <Note kind="warn">
                        {draft.status === 'stopped' ? 'Stopped before finishing.' : draft.status === 'interrupted' ? 'Interrupted when the app closed.' : (draft.error ?? 'The draft could not be rendered.')} Your storyboard and footage are untouched. Assemble again to retry.
                      </Note>
                    ) : draft.resourceId ? (
                      <video src={`/api/resources/${draft.resourceId}/file`} controls preload="metadata" />
                    ) : (
                      <Note kind="plain">The rendered file was deleted from the library. The edit plan below is kept.</Note>
                    )}
                    {draft.notes.length > 0 && (
                      <Note kind={draft.notes.some((n) => /no eligible|not available|not burned|not generated/i.test(n)) ? 'warn' : 'plain'}>
                        <b>Editor’s notes</b>
                        <ul style={{ margin: 0, paddingInlineStart: 16 }}>{draft.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                      </Note>
                    )}
                    {draft.edl && (
                      <details>
                        <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>Edit decisions ({draft.edl.clips.length} shots)</summary>
                        <div className="table-wrap" style={{ marginBlockStart: 6 }}>
                          <table className="table small">
                            <thead><tr><th>Shot</th><th>Footage</th><th className="num">In–out</th><th>Why</th></tr></thead>
                            <tbody>
                              {draft.edl.clips.map((c, i) => (
                                <tr key={i}>
                                  <td><b>{c.shotId}</b></td>
                                  <td>{c.assetId ? (d.assets.find((a) => a.id === c.assetId)?.name ?? 'Footage no longer eligible') : <span className="chip warn">Placeholder</span>}</td>
                                  <td className="num mono">{c.inS.toFixed(1)}–{c.outS.toFixed(1)}</td>
                                  <td className="muted">{c.reason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}
                    {draft.status === 'completed' && (
                      <div className="row wrap">
                        <input className="input grow" style={{ minInlineSize: 180 }} aria-label={`Revision for draft v${draft.version}`} placeholder="Ask for a change — “shorter opening”, “faster pacing”, “different shot for S03”" value={revising[draft.id] ?? ''} onChange={(e) => setRevising((r) => ({ ...r, [draft.id]: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && revising[draft.id]?.trim() && !busyDraft && revise(draft)} />
                        <button className="btn sm" disabled={!revising[draft.id]?.trim() || busyDraft} onClick={() => revise(draft)} title="Makes a new draft from the same footage. Nothing is regenerated."><Wand2 size={13} /> Revise</button>
                        {draft.resourceId && <a className="btn sm" href={`/api/resources/${draft.resourceId}/file?download=1`}><Download size={13} /> Download MP4</a>}
                        <button className="btn ghost icon sm danger" aria-label={`Delete draft v${draft.version}`} title="Delete this draft" onClick={() => setRemoving(draft)}><Trash2 size={13} /></button>
                      </div>
                    )}
                    {draft.status !== 'completed' && draft.status !== 'processing' && (
                      <div className="row"><button className="btn ghost sm danger" onClick={() => setRemoving(draft)}>Remove this attempt</button></div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      </div>

      {generating && <GenerateDialog shot={generating} version={version} videoId={videoId} cap={cap} onClose={() => setGenerating(null)} onStarted={kick} />}
      {removing && (
        <Modal title={`Delete draft v${removing.version}?`} onClose={() => setRemoving(null)} footer={<><button className="btn" autoFocus onClick={() => setRemoving(null)}>Cancel</button><button className="btn danger primary" onClick={() => api.del<ProductionData>(`/drafts/${removing.id}`).then((next) => (data.setData(next), setRemoving(null), toast('Draft deleted.'))).catch(fail)}>Delete permanently</button></>}>
          <p>The draft and its rendered video file are erased. This cannot be undone.</p>
          <p className="muted small">Your storyboard, its saved versions, your footage and generated clips are not affected.</p>
        </Modal>
      )}
    </>
  );
}

function GenerateDialog({ shot, version, videoId, cap, onClose, onStarted }: { shot: Shot; version: StoryboardVersion; videoId: string; cap: ProductionData['capabilities']; onClose: () => void; onStarted: () => void }) {
  const { openSettings } = useSystem();
  const { fail, toast } = useToast();
  const [prompt, setPrompt] = useState([shot.visual, shot.framing].filter(Boolean).join('. '));
  const [busy, setBusy] = useState(false);
  const planned = Math.round((shot.endS - shot.startS) * 10) / 10;
  const start = async () => {
    setBusy(true);
    try {
      await api.post(`/videos/${videoId}/generations`, { storyboardVersionId: version.id, shotId: shot.id, prompt });
      toast(`Generating a clip for ${shot.id}…`, 'It will appear under eligible footage when ready.');
      onStarted();
      onClose();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Generate a clip for ${shot.id}`}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>{cap.generation === 'not_connected' ? <button className="btn primary" onClick={() => (onClose(), openSettings())}>Connect Higgsfield</button> : <button className="btn primary" disabled={!prompt.trim() || busy} onClick={start}>{busy && <Spinner />}{cap.generation === 'demo' ? 'Create demo clip (free)' : 'Generate (uses API balance)'}</button>}</>}
    >
      <label className="field">
        <span>What the clip should show</span>
        <textarea className="textarea" rows={4} autoFocus value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <small>Starts from the shot’s Visual and Framing in storyboard version {version.version}. Planned length {planned} s, {version.storyboard.aspect}.</small>
      </label>
      {cap.generation === 'higgsfield' ? (
        <Note kind="warn">
          <b>Before you start.</b> This sends the prompt to Higgsfield (<code>{cap.generationModel}</code>) and is charged to your Higgsfield <b>API</b> balance. The price depends on the model and is shown in your Higgsfield dashboard — this app cannot read it in advance. Length, resolution, audio and visual consistency are whatever the model returns; the clip may not match the planned length. Stopping only cancels a request that is still queued.
        </Note>
      ) : cap.generation === 'demo' ? (
        <Note>Demo mode makes a synthetic test-pattern clip on this computer so you can try the workflow. Nothing is sent to a provider and nothing is charged.</Note>
      ) : (
        <Note kind="plain">Video generation needs a Higgsfield API key pair. Without it you can still assemble drafts from footage you upload.</Note>
      )}
      <p className="muted small">The result is saved in Production Assets → Generated, labelled as AI-generated and tied to this shot and storyboard version. Do not put product claims in the prompt that your Brief does not support.</p>
    </Modal>
  );
}
