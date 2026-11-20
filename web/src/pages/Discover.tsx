import { Check, ChevronDown, Download, ExternalLink, Film, Link2, RotateCcw, Search, Smartphone, Sparkles, Tv } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Acquisition, Candidate, DiscoveryPlatform, DiscoveryRun, VideoFormat } from '../../../shared/types.ts';
import { fmtTime } from '../../../shared/types.ts';
import { api, fmtCount, fmtDate, useData } from '../api.ts';
import { JobStrip, useProject, useSystem } from '../App.tsx';
import { Empty, isSubmitEnter, Modal, Note, Spinner, tabKeys, useToast } from '../ui.tsx';

export const PLATFORM_LABEL: Record<string, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', other: 'Web' };
const BROWSERS = [
  ['chrome', 'Chrome'],
  ['safari', 'Safari'],
  ['firefox', 'Firefox'],
  ['edge', 'Edge'],
  ['brave', 'Brave'],
] as const;

interface Capabilities {
  acquisitionReady: boolean;
  platforms: { platform: string; discovery: string; verified: boolean; acquisition: string }[];
}

/** Opt-in use of the person's own browser login, for sites that require it. */
function LoginOption({ on, browser, onChange }: { on: boolean; browser: string; onChange: (on: boolean, browser: string) => void }) {
  return (
    <div className="row wrap small">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked, browser)} /> Use my browser’s login for sites that require it
      </label>
      {on && (
        <select className="select" style={{ inlineSize: 'auto', minBlockSize: 28, padding: '2px 8px' }} aria-label="Browser" value={browser} onChange={(e) => onChange(true, e.target.value)}>
          {BROWSERS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      )}
      {on && <span className="muted">Reads your existing sign-in from that browser on this computer only, for these downloads; it is never stored or sent anywhere else.</span>}
    </div>
  );
}

function useLoginPref() {
  const [on, setOn] = useState(false);
  const [browser, setBrowser] = useState(() => {
    try {
      return localStorage.getItem('va.loginBrowser') ?? 'chrome';
    } catch {
      return 'chrome';
    }
  });
  const set = (nextOn: boolean, nextBrowser: string) => {
    setOn(nextOn);
    setBrowser(nextBrowser);
    try {
      localStorage.setItem('va.loginBrowser', nextBrowser);
    } catch {
      /* storage unavailable */
    }
  };
  return { on, browser, set };
}

const STATUS: Record<Acquisition['status'], { label: string; tone: string }> = {
  queued: { label: 'Waiting', tone: '' },
  downloading: { label: 'Downloading…', tone: 'violet' },
  done: { label: 'In library', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
  stopped: { label: 'Stopped', tone: 'warn' },
};

/** Paste many links, download them one after another, see each result, retry failures individually. */
export function BulkDownloadDialog({ onClose, initialText = '' }: { onClose: () => void; initialText?: string }) {
  const { project, kick } = useProject();
  const { fail, toast } = useToast();
  const caps = useData<Capabilities>('/discovery/capabilities');
  const [text, setText] = useState(initialText);
  const [parsed, setParsed] = useState<{ urls: string[]; duplicates: number }>({ urls: [], duplicates: 0 });
  const [batch, setBatch] = useState<string | null>(null);
  const [rows, setRows] = useState<Acquisition[]>([]);
  const [busy, setBusy] = useState(false);
  const login = useLoginPref();

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!text.trim()) return setParsed({ urls: [], duplicates: 0 });
      api.post<{ urls: string[]; duplicates: number }>(`/projects/${project.id}/acquire/parse`, { text }).then(setParsed).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(t);
  }, [text, project.id]);

  const active = rows.some((r) => r.status === 'queued' || r.status === 'downloading');
  useEffect(() => {
    if (!batch) return;
    const load = () => api.get<Acquisition[]>(`/projects/${project.id}/acquisitions?batch=${batch}`).then(setRows).catch(() => undefined);
    void load();
    if (!active && rows.length) return;
    const t = window.setInterval(load, 1200);
    return () => window.clearInterval(t);
  }, [batch, active, project.id, rows.length]);

  const start = async () => {
    setBusy(true);
    try {
      const out = await api.post<{ batchId: string; items: Acquisition[] }>(`/projects/${project.id}/acquire`, { text, useLogin: login.on, browser: login.browser });
      setBatch(out.batchId);
      setRows(out.items);
      kick();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const retry = (row: Acquisition) =>
    api
      .post(`/acquisitions/${row.id}/retry`, { useLogin: login.on || row.useLogin, browser: login.browser })
      .then(() => (setRows((all) => all.map((r) => (r.id === row.id ? { ...r, status: 'queued', error: null } : r))), kick()))
      .catch(fail);
  const saveLinks = async () => {
    for (const url of parsed.urls) await api.post(`/projects/${project.id}/links`, { url }).catch(fail);
    toast(`${parsed.urls.length} link${parsed.urls.length === 1 ? '' : 's'} saved as records only.`, 'Nothing was downloaded, so they cannot be analysed until they are.');
    onClose();
  };
  const done = rows.filter((r) => r.status === 'done').length;
  const failed = rows.filter((r) => r.status === 'failed').length;

  return (
    <Modal
      title="Download from links"
      wide
      onClose={onClose}
      footer={
        batch ? (
          <>
            <span className="muted small grow">
              {done} of {rows.length} in the library{failed ? ` · ${failed} failed` : ''}
              {active ? ' · keep working, downloads continue in the background' : ''}
            </span>
            <button className="btn primary" onClick={onClose}>
              {active ? 'Continue in background' : 'Done'}
            </button>
          </>
        ) : (
          <>
            <button className="btn" disabled={!parsed.urls.length} onClick={saveLinks} title="Keep the addresses as reference records. Nothing is downloaded.">
              Save as links only
            </button>
            <button className="btn primary" disabled={!parsed.urls.length || busy || caps.data?.acquisitionReady === false} onClick={start}>
              {busy ? <Spinner /> : <Download size={15} />} Download {parsed.urls.length || ''} {parsed.urls.length === 1 ? 'video' : 'videos'}
            </button>
          </>
        )
      }
    >
      {!batch ? (
        <>
          <label className="field">
            <span>Paste links — one per line, or any text that contains them</span>
            <textarea className="textarea" data-autofocus="" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={'https://www.tiktok.com/@creator/video/…\nhttps://www.instagram.com/reel/…\nhttps://www.youtube.com/shorts/…'} />
            <small>
              {parsed.urls.length ? `${parsed.urls.length} link${parsed.urls.length === 1 ? '' : 's'} found${parsed.duplicates ? ` · ${parsed.duplicates} duplicate${parsed.duplicates === 1 ? '' : 's'} removed` : ''}.` : 'YouTube, TikTok, Instagram and most other video sites.'} Videos go into References, one after another.
            </small>
          </label>
          <LoginOption on={login.on} browser={login.browser} onChange={login.set} />
          {caps.data?.acquisitionReady === false && <Note kind="warn">Downloading needs yt-dlp on this computer, and it was not found. Run Setup again — it installs it.</Note>}
        </>
      ) : (
        <ul className="list" style={{ gap: 6 }} aria-live="polite">
          {rows.map((r) => (
            <li key={r.id} className="row top" style={{ padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }}>
              <span className="chip" style={{ flex: 'none' }}>
                {PLATFORM_LABEL[r.platform] ?? 'Web'}
              </span>
              <div className="grow col gap-4" style={{ gap: 2 }}>
                <span className="truncate" style={{ fontWeight: 600 }}>
                  {r.title || r.url.replace(/^https?:\/\/(www\.)?/, '')}
                </span>
                {r.title && <span className="muted small truncate">{r.url}</span>}
                {r.error && <span className="small" style={{ color: 'var(--bad)' }}>{r.error}</span>}
                {r.note && !r.error && <span className="muted small">{r.note}</span>}
              </div>
              <span className={`chip ${STATUS[r.status].tone}`}>
                {r.status === 'downloading' && <Spinner />} {STATUS[r.status].label}
              </span>
              {(r.status === 'failed' || r.status === 'stopped') && (
                <button className="btn sm" onClick={() => retry(r)}>
                  <RotateCcw size={12} /> Retry
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ---------- Discover workspace ----------

type FormatChoice = 'both' | VideoFormat;

export function DiscoverPage() {
  const { project, base, tick, kick, jobFor } = useProject();
  const { status } = useSystem();
  const { fail, toast } = useToast();
  const navigate = useNavigate();
  const data = useData<{ runs: DiscoveryRun[]; capabilities: Capabilities }>(`/projects/${project.id}/discovery`, [tick]);
  const [instruction, setInstruction] = useState('');
  const [formatChoice, setFormatChoice] = useState<FormatChoice>('both');
  const [platforms, setPlatforms] = useState<Set<DiscoveryPlatform>>(new Set(['youtube', 'tiktok', 'instagram']));
  const [creators, setCreators] = useState('');
  const [tab, setTab] = useState<VideoFormat>('short');
  const [platformFilter, setPlatformFilter] = useState<'all' | DiscoveryPlatform>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const login = useLoginPref();
  const job = jobFor('discovery');
  const run = data.data?.runs[0];
  const seeded = useRef(false);

  useEffect(() => {
    if (seeded.current || !data.data) return;
    seeded.current = true;
    setInstruction(run?.instruction ?? project.brief.fields.objective?.value ?? '');
  }, [data.data, run, project.brief.fields.objective]);

  const candidates = useMemo(() => (run?.candidates ?? []).filter((c) => c.kind === 'verified'), [run]);
  const counts = { short: candidates.filter((c) => c.format === 'short').length, long: candidates.filter((c) => c.format !== 'short').length };
  useEffect(() => {
    if (counts.short === 0 && counts.long > 0) setTab('long');
    else if (counts.long === 0 && counts.short > 0) setTab('short');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id]);
  const visible = candidates.filter((c) => (tab === 'short' ? c.format === 'short' : c.format !== 'short') && (platformFilter === 'all' || c.platform === platformFilter));
  const downloadable = (c: Candidate) => c.status === 'candidate' || c.status === 'failed';

  const find = () => {
    setSelected(new Set());
    api
      .post(`/projects/${project.id}/discovery`, {
        instruction,
        formats: formatChoice === 'both' ? ['short', 'long'] : [formatChoice],
        platforms: [...platforms],
        creators,
        useLogin: login.on,
        browser: login.browser,
      })
      .then(kick)
      .catch(fail);
  };
  const download = (ids: string[]) =>
    api
      .post(`/projects/${project.id}/acquire`, { candidateIds: ids, useLogin: login.on, browser: login.browser })
      .then(() => {
        toast(`Downloading ${ids.length} video${ids.length === 1 ? '' : 's'} into References.`, 'You can keep browsing; they appear in the Library as they finish.');
        setSelected(new Set());
        kick();
        data.reload();
      })
      .catch(fail);
  const togglePlatform = (p: DiscoveryPlatform) => setPlatforms((s) => {
    const n = new Set(s);
    if (n.has(p)) n.delete(p);
    else n.add(p);
    return n.size ? n : s;
  });
  const blocked = (run?.basis.platforms ?? []).filter((o) => o.status === 'blocked' || o.status === 'no_results');

  return (
    <div className="page">
      <div className="page-head">
        <h1>Discover</h1>
        <p className="grow">Find popular videos worth studying for what you want to make, then download the ones you like.</p>
        <button className="btn" onClick={() => setBulk(true)}>
          <Link2 size={15} /> Paste links
        </button>
      </div>

      <div className="scroll grow col gap-12" style={{ paddingBlockEnd: 16 }}>
      <section className="panel pad col gap-12" aria-label="Search" style={{ flex: 'none' }}>
        <div className="row wrap top">
          <label className="field grow" style={{ minInlineSize: 280 }}>
            <span>What do you want to make?</span>
            <input className="input" style={{ minBlockSize: 40, fontSize: 15 }} value={instruction} placeholder="e.g. funny cat videos · phone unboxing · skincare routine for teens" onChange={(e) => setInstruction(e.target.value)} onKeyDown={(e) => isSubmitEnter(e) && instruction.trim() && !job && find()} />
          </label>
          <button className="btn primary" style={{ alignSelf: 'flex-end', minBlockSize: 40 }} disabled={!instruction.trim() || Boolean(job) || data.data?.capabilities.acquisitionReady === false} onClick={find}>
            {job ? <Spinner /> : <Sparkles size={16} />} Find references
          </button>
        </div>
        <div className="row wrap gap-16">
          <div className="row" role="radiogroup" aria-label="Format">
            {(['both', 'short', 'long'] as const).map((f) => (
              <button key={f} role="radio" aria-checked={formatChoice === f} className={`btn sm ${formatChoice === f ? 'primary' : ''}`} onClick={() => setFormatChoice(f)}>
                {f === 'both' ? 'Short & long' : f === 'short' ? 'Short-form' : 'Long-form'}
              </button>
            ))}
          </div>
          <div className="row wrap" aria-label="Platforms">
            {(['youtube', 'tiktok', 'instagram'] as const).map((p) => (
              <label key={p} className="check small">
                <input type="checkbox" checked={platforms.has(p)} onChange={() => togglePlatform(p)} /> {PLATFORM_LABEL[p]}
              </label>
            ))}
          </div>
        </div>
        <details>
          <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
            More options
          </summary>
          <div className="col gap-12" style={{ marginBlockStart: 8 }}>
            <label className="field">
              <span>Accounts to look at (optional)</span>
              <input className="input" value={creators} onChange={(e) => setCreators(e.target.value)} placeholder="@creator, tiktok:@another, instagram:@brand" />
              <small>TikTok and Instagram cannot be searched by keyword from outside their apps, so Discover reads the recent videos of accounts known for this kind of content. Add any you already know.</small>
            </label>
            <LoginOption on={login.on} browser={login.browser} onChange={login.set} />
          </div>
        </details>
        {data.data?.capabilities.acquisitionReady === false && <Note kind="warn">Discover needs yt-dlp on this computer, and it was not found. Run Setup again — it installs it.</Note>}
        {status?.provider === 'none' && <Note kind="plain">No AI provider is connected: your words are searched as typed, no creators are suggested, and results are not checked for fit.</Note>}
        <JobStrip job={job} />
      </section>

      {!run ? (
        <section className="panel" style={{ flex: 'none' }}>
          <Empty icon={<Search size={30} />} title="Find what the best videos of this kind do">
            <p>Describe the video you want to make. Discover looks for popular, relevant videos on YouTube and TikTok — short-form and long-form separately — so you can study how they are shot and edited.</p>
          </Empty>
        </section>
      ) : run.status !== 'complete' ? (
        !job && <Note kind="warn">The last search {run.status === 'stopped' ? 'was stopped' : 'did not finish'}. Nothing was added to the library.</Note>
      ) : (
        <section className="panel" style={{ flex: 'none' }} aria-label="Results">
          <div className="panel-head discover-bar" style={{ flexWrap: 'wrap' }}>
            <div className="row" role="tablist" aria-label="Format" onKeyDown={tabKeys}>
              {(['short', 'long'] as const).map((f) => (
                <button type="button" id={`results-${f}`} key={f} role="tab" tabIndex={tab === f ? 0 : -1} aria-selected={tab === f} className={`btn sm ${tab === f ? 'primary' : 'ghost'}`} onClick={() => setTab(f)}>
                  {f === 'short' ? <Smartphone size={13} /> : <Tv size={13} />} {f === 'short' ? 'Short-form' : 'Long-form'} ({counts[f]})
                </button>
              ))}
            </div>
            <select className="select" style={{ inlineSize: 'auto' }} aria-label="Platform" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value as typeof platformFilter)}>
              <option value="all">All platforms</option>
              {(['youtube', 'tiktok', 'instagram'] as const).map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABEL[p]}
                </option>
              ))}
            </select>
            <span className="muted small grow">“{run.instruction}” · {fmtDate(run.createdAt)}</span>
            <button className="btn sm ghost" disabled={!visible.some(downloadable)} onClick={() => setSelected(new Set(visible.filter(downloadable).map((c) => c.id)))}>
              Select all
            </button>
            <button className="btn sm primary" disabled={!selected.size} onClick={() => download([...selected])}>
              <Download size={13} /> Download selected ({selected.size})
            </button>
          </div>

          {blocked.length > 0 && (
            <div className="col gap-4" style={{ padding: '10px 14px 0' }}>
              {blocked.map((o) => (
                <Note key={o.platform} kind={o.status === 'blocked' ? 'warn' : 'plain'}>
                  <div className="row between wrap">
                    <span>
                      <b>{PLATFORM_LABEL[o.platform]}:</b> {o.note}
                    </span>
                    <button className="btn sm" onClick={() => setBulk(true)}>
                      <Link2 size={12} /> Paste links
                    </button>
                  </div>
                </Note>
              ))}
            </div>
          )}

          <div role="tabpanel" aria-labelledby={`results-${tab}`}>
            {visible.length === 0 ? (
              <Empty icon={<Film size={28} />} title={`No ${tab === 'short' ? 'short-form' : 'long-form'} results${platformFilter === 'all' ? '' : ` on ${PLATFORM_LABEL[platformFilter]}`}`} />
            ) : (
              <div className="results">
                {visible.map((c) => (
                  <ResultCard key={c.id} c={c} checked={selected.has(c.id)} onCheck={(on) => setSelected((s) => { const n = new Set(s); if (on) n.add(c.id); else n.delete(c.id); return n; })} onDownload={() => download([c.id])} onOpenLibrary={() => navigate(`${base}/review/${c.resourceId}`)} />
                ))}
              </div>
            )}
          </div>

          <details className="basis">
            <summary>
              <ChevronDown size={14} /> How these were found
            </summary>
            <div className="col gap-12">
              <div className="row wrap small">
                {(run.basis.platforms ?? []).filter((o) => o.status !== 'not_requested').map((o) => (
                  <span key={o.platform} className={`chip ${o.status === 'ok' ? 'ok' : o.status === 'blocked' ? 'warn' : ''}`} title={o.note}>
                    {PLATFORM_LABEL[o.platform]}: {o.status === 'ok' ? `${o.found} found` : o.status === 'blocked' ? 'unavailable' : 'nothing found'}
                  </span>
                ))}
              </div>
              {run.basis.plan && (
                <div className="small col gap-4">
                  <span>
                    <b>Searches:</b> {run.basis.plan.queries.join(' · ')}
                    {run.basis.plan.hashtags.length ? ` · ${run.basis.plan.hashtags.map((h) => `#${h}`).join(' ')}` : ''}
                  </span>
                  {run.basis.plan.creators.length > 0 && (
                    <span>
                      <b>Accounts:</b>{' '}
                      {run.basis.plan.creators.map((c) => `${c.name || c.handle} (${PLATFORM_LABEL[c.platform]}${c.suggested ? ', suggested' : ''})`).join(' · ')}
                    </span>
                  )}
                </div>
              )}
              <p className="small">{run.basis.method}</p>
              <p className="small muted">{run.basis.scope}</p>
              <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18 }}>
                {run.basis.limits.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          </details>
        </section>
      )}

      </div>
      {bulk && <BulkDownloadDialog onClose={() => (setBulk(false), data.reload())} />}
    </div>
  );
}

function ResultCard({ c, checked, onCheck, onDownload, onOpenLibrary }: { c: Candidate; checked: boolean; onCheck: (on: boolean) => void; onDownload: () => void; onOpenLibrary: () => void }) {
  const [thumbOk, setThumbOk] = useState(true);
  const short = c.format === 'short';
  const age = c.metrics.ageDays;
  return (
    <article className={`result ${checked ? 'checked' : ''}`}>
      <div className={`result-thumb ${short ? 'tall' : ''}`}>
        {c.thumb && thumbOk ? <img src={`/api/candidates/${c.id}/thumb`} alt="" loading="lazy" onError={() => setThumbOk(false)} /> : <Film size={22} />}
        {c.meta.durationS != null && <span className="dur">{fmtTime(c.meta.durationS)}</span>}
        {(c.status === 'candidate' || c.status === 'failed') && (
          <label className="pick" title="Select">
            <input type="checkbox" aria-label={`Select ${c.title}`} checked={checked} onChange={(e) => onCheck(e.target.checked)} />
          </label>
        )}
      </div>
      <div className="col gap-4" style={{ padding: '8px 10px 10px', gap: 4, flex: 1 }}>
        <b className="clamp2" title={c.title}>
          {c.title}
        </b>
        <span className="row small muted" style={{ gap: 6 }}>
          <span className="truncate">{c.creator || '—'}</span>
          <span>·</span>
          <span>{PLATFORM_LABEL[c.platform]}</span>
          <span className={`chip ${short ? 'violet' : 'blue'}`} style={{ marginInlineStart: 'auto' }}>
            {short ? 'Short' : 'Long'}
          </span>
        </span>
        <span className="small metrics">
          <b>{fmtCount(c.metrics.views)}</b> views
          {c.metrics.likes != null && <> · {fmtCount(c.metrics.likes)} likes</>}
          {c.metrics.comments != null && <> · {fmtCount(c.metrics.comments)} comments</>}
          {age != null && <> · {age <= 1 ? 'today' : `${age} d ago`}</>}
        </span>
        {c.reason && <span className="small">{c.reason}</span>}
        {c.meta.via && <span className="small muted">{c.meta.via}</span>}
        <div className="row" style={{ marginBlockStart: 'auto', paddingBlockStart: 4 }}>
          <a className="btn sm" href={c.url} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={12} /> Open
          </a>
          {c.status === 'acquired' ? (
            <button className="btn sm" onClick={onOpenLibrary}>
              <Check size={12} /> In library
            </button>
          ) : c.status === 'acquiring' ? (
            <span className="chip violet">
              <Spinner /> Downloading
            </span>
          ) : (
            <button className="btn sm primary" onClick={onDownload}>
              <Download size={12} /> {c.status === 'failed' ? 'Retry' : 'Download'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
