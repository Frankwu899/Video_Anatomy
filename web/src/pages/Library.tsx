import {
  ExternalLink, File as FileIcon, FileText, Film, Folder as FolderIcon, FolderPlus, Image as ImageIcon, LayoutGrid, Link2, List, Microscope, MonitorPlay, Music, Pencil, RotateCcw, Scissors, Search, Sparkles, Trash2, Upload,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { fmtTime, type Candidate, type Coverage, type DiscoveryRun, type Folder, type Resource, type Series, type Video } from '../../../shared/types.ts';
import { api, fmtBytes, fmtCount, fmtDate, useData } from '../api.ts';
import { JobStrip, useProject, useSystem } from '../App.tsx';
import { ConfirmDelete, Empty, Menu, Modal, Note, Prompt, Spinner, useToast, isSubmitEnter } from '../ui.tsx';

type Row = Resource & { coverage: Coverage | null };
interface Lib {
  folders: Folder[];
  resources: Row[];
  trashCount: number;
}

const PLATFORM: Record<string, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', other: 'Other' };
const KIND_ICON = { video: Film, audio: Music, image: ImageIcon, document: FileText, link: Link2, other: FileIcon };
const ORIGIN_LABEL: Record<Resource['origin'], string> = { upload: 'Uploaded', url: 'Acquired from URL', discovery: 'Acquired via Discovery', generated: 'AI-generated', draft: 'Agent-edited draft', link: 'External link — not acquired' };

export function coverageChip(c: Coverage | null) {
  if (!c) return null;
  const states = [c.speech.state, c.visual.state];
  if (states.includes('processing')) return <span className="chip violet">Recognising…</span>;
  if (states.every((s) => s === 'not_run' || s === 'no_audio_track')) return <span className="chip">Not recognised</span>;
  if (states.includes('partial') || states.includes('failed')) return <span className="chip warn" title="Some parts are missing. Open in Review to retry only those parts.">Partial</span>;
  return <span className="chip ok">Recognised</span>;
}

function Thumb({ r }: { r: Resource }) {
  const Icon = KIND_ICON[r.kind];
  const [failed, setFailed] = useState(false);
  return (
    <span className="thumb">
      {(r.kind === 'video' || r.kind === 'image') && r.file && !failed ? <img src={`/api/resources/${r.id}/thumb`} alt="" loading="lazy" onError={() => setFailed(true)} /> : <Icon size={16} />}
    </span>
  );
}

export function LibraryPage() {
  const { project, tick, kick, jobFor, base } = useProject();
  const lib = useData<Lib>(`/projects/${project.id}/library`, [tick]);
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'trash' ? 'trash' : 'files';
  const { toast, fail } = useToast();
  const navigate = useNavigate();
  const [folderId, setFolderId] = useState<string | 'all'>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'new' | 'name' | 'size' | 'duration'>('new');
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [inspected, setInspected] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<null | { kind: 'folder' | 'url' | 'discover' } | { kind: 'rename' | 'move' | 'delete'; target: Resource | Folder; isFolder: boolean } | { kind: 'bulk-move' }>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const data = lib.data;
  const folders = data?.folders ?? [];
  const tree = useMemo(() => {
    const out: { folder: Folder; depth: number }[] = [];
    const order = ['inbox', 'references', 'documents', 'production'];
    const walk = (parentId: string | null, depth: number) => {
      const kids = folders.filter((f) => f.parentId === parentId).sort((a, b) => (a.systemKey || b.systemKey ? order.indexOf(a.systemKey ?? 'zz') - order.indexOf(b.systemKey ?? 'zz') : a.name.localeCompare(b.name)));
      for (const f of kids) {
        out.push({ folder: f, depth });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [folders]);

  const visible = useMemo(() => {
    let rows = data?.resources ?? [];
    if (folderId !== 'all') rows = rows.filter((r) => r.folderId === folderId);
    const term = search.trim().toLowerCase();
    if (term) rows = rows.filter((r) => r.name.toLowerCase().includes(term) || r.source.title?.toLowerCase().includes(term) || r.source.creator?.toLowerCase().includes(term));
    const by = { new: (a: Row, b: Row) => b.createdAt.localeCompare(a.createdAt), name: (a: Row, b: Row) => a.name.localeCompare(b.name), size: (a: Row, b: Row) => (b.size ?? 0) - (a.size ?? 0), duration: (a: Row, b: Row) => (b.duration ?? 0) - (a.duration ?? 0) }[sort];
    return [...rows].sort(by);
  }, [data, folderId, search, sort]);

  const current = folders.find((f) => f.id === folderId);
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name ?? '—';
  const item = data?.resources.find((r) => r.id === inspected) ?? null;
  const selectedCount = data?.resources.filter((r) => r.selected).length ?? 0;

  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    const limit = (useLimit.current ?? 2048) * 1024 * 1024;
    const tooBig = list.filter((f) => f.size > limit);
    // Limits are explained at admission, not after a long wait (PRD M5).
    if (tooBig.length) return fail(new Error(`${tooBig[0].name} is larger than the ${useLimit.current} MB limit. Trim or compress it first.`));
    setUploading(list.length);
    const form = new FormData();
    if (folderId !== 'all') form.set('folderId', folderId);
    for (const f of list) form.append('files', f);
    try {
      const out = await api.post<Lib & { added: Resource[] }>(`/projects/${project.id}/resources`, form);
      lib.setData(out);
      const dest = folderName(out.added[0]?.folderId ?? null);
      toast(`${out.added.length} file${out.added.length === 1 ? '' : 's'} added to ${dest}.`, out.added.some((a) => a.productionUse) ? 'Files added to Production Assets are available to the editing agent.' : undefined);
      if (out.added.length === 1) setInspected(out.added[0].id);
    } catch (e) {
      fail(e);
    } finally {
      setUploading(0);
    }
  };
  const { status } = useSystem();
  const useLimit = useRef<number | undefined>(undefined);
  useLimit.current = status?.limits.maxUploadMb;

  const patch = (id: string, body: Record<string, unknown>) => api.patch<Lib>(`/resources/${id}`, body).then(lib.setData).catch(fail);
  const bulk = (action: string, extra: Record<string, unknown> = {}) => api.post<Lib>(`/projects/${project.id}/resources/bulk`, { ids: [...checked], action, ...extra }).then((d) => (lib.setData(d), setChecked(new Set()))).catch(fail);
  const toggleCheck = (id: string) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const acquireJob = jobFor('acquire');

  if (!data) return <div className="page center"><Spinner /></div>;
  if (view === 'trash') return <TrashView onBack={() => setParams({})} />;

  const rowMenu = (r: Row) => [
    ...(r.kind === 'video' || r.kind === 'audio' ? [{ label: 'Open in Review', icon: <MonitorPlay size={14} />, onSelect: () => navigate(`${base}/review/${r.id}`) }] : []),
    ...(r.source.url ? [{ label: 'Open source link', icon: <ExternalLink size={14} />, onSelect: () => window.open(r.source.url, '_blank', 'noopener') }] : []),
    { label: 'Rename', icon: <Pencil size={14} />, onSelect: () => setDialog({ kind: 'rename', target: r, isFolder: false }) },
    { label: 'Move to…', icon: <FolderIcon size={14} />, onSelect: () => setDialog({ kind: 'move', target: r, isFolder: false }) },
    { label: 'Move to Trash…', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => setDialog({ kind: 'delete', target: r, isFolder: false }) },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h1>Library</h1>
        <p className="grow">
          {selectedCount > 0 ? `${selectedCount} source${selectedCount === 1 ? '' : 's'} selected for analysis.` : 'Bring in references and production material. Mark the sources you want analysed.'}
        </p>
        <button className="btn" onClick={() => setDialog({ kind: 'discover' })}>
          <Sparkles size={15} /> Discover
        </button>
        <button className="btn" onClick={() => setDialog({ kind: 'url' })}>
          <Link2 size={15} /> Paste URL
        </button>
        <button className="btn primary" onClick={() => fileInput.current?.click()} disabled={uploading > 0}>
          {uploading ? <Spinner /> : <Upload size={15} />} Upload
        </button>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files).then(() => (e.target.value = ''))} />
      </div>
      <JobStrip job={acquireJob} />

      <div className="split" style={{ gridTemplateColumns: item ? '200px minmax(0, 1fr) 300px' : '200px minmax(0, 1fr)' }}>
        <aside className="panel" aria-label="Folders">
          <div className="scroll grow" style={{ padding: 6 }}>
            <ul className="list tree">
              <li>
                <button className="list-item" aria-current={folderId === 'all'} onClick={() => setFolderId('all')}>
                  <LayoutGrid size={15} /> <span className="grow">All files</span> <span className="muted small">{data.resources.length}</span>
                </button>
              </li>
              {tree.map(({ folder, depth }) => (
                <li key={folder.id} className="row gap-4">
                  <button className={`list-item depth-${Math.min(depth, 3)}`} aria-current={folderId === folder.id} onClick={() => setFolderId(folder.id)}>
                    <FolderIcon size={15} /> <span className="grow truncate">{folder.name}</span>
                    <span className="muted small">{data.resources.filter((r) => r.folderId === folder.id).length || ''}</span>
                  </button>
                  <Menu
                    label={`Actions for folder ${folder.name}`}
                    items={[
                      { label: 'New subfolder', icon: <FolderPlus size={14} />, onSelect: () => (setFolderId(folder.id), setDialog({ kind: 'folder' })) },
                      { label: 'Rename', icon: <Pencil size={14} />, onSelect: () => setDialog({ kind: 'rename', target: folder, isFolder: true }) },
                      ...(folder.systemKey ? [] : [
                        { label: 'Move to…', icon: <FolderIcon size={14} />, onSelect: () => setDialog({ kind: 'move' as const, target: folder, isFolder: true }) },
                        { label: 'Move to Trash…', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => setDialog({ kind: 'delete' as const, target: folder, isFolder: true }) },
                      ]),
                    ]}
                  />
                </li>
              ))}
            </ul>
          </div>
          <div style={{ padding: 6, borderBlockStart: '1px solid var(--line)' }} className="col gap-4">
            <button className="list-item" onClick={() => setDialog({ kind: 'folder' })}>
              <FolderPlus size={15} /> New folder
            </button>
            <button className="list-item" onClick={() => setParams({ view: 'trash' })}>
              <Trash2 size={15} /> <span className="grow">Trash</span> <span className="muted small">{data.trashCount || ''}</span>
            </button>
          </div>
        </aside>

        <section
          className={`panel ${dragging ? 'dropzone' : ''}`}
          aria-label="Files"
          onDragOver={(e) => (e.preventDefault(), setDragging(true))}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => (e.preventDefault(), setDragging(false), void upload(e.dataTransfer.files))}
        >
          <div className="panel-head">
            {checked.size > 0 ? (
              <>
                <b className="grow">{checked.size} checked</b>
                <button className="btn sm" onClick={() => bulk('select')}><Microscope size={13} /> Select for analysis</button>
                <button className="btn sm" onClick={() => setDialog({ kind: 'bulk-move' })}>Move…</button>
                <button className="btn sm danger" onClick={() => bulk('trash').then(() => toast('Moved to Trash.', 'Restore them from Trash at any time.'))}><Trash2 size={13} /> Trash</button>
                <button className="btn ghost sm" onClick={() => setChecked(new Set())}>Clear</button>
              </>
            ) : (
              <>
                <h2 className="truncate">{current?.name ?? 'All files'}</h2>
                <span className="muted small grow">{folderId === 'all' ? 'Everything in this project' : `Uploads go to ${current?.name}`}</span>
                <label style={{ position: 'relative' }}>
                  <span className="sr-only">Search files</span>
                  <Search size={14} style={{ position: 'absolute', insetInlineStart: 9, insetBlockStart: 9, color: 'var(--ink-3)' }} />
                  <input className="input" style={{ paddingInlineStart: 28, inlineSize: 170 }} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
                <select className="select" style={{ inlineSize: 'auto' }} aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                  <option value="new">Newest</option>
                  <option value="name">Name</option>
                  <option value="size">Size</option>
                  <option value="duration">Duration</option>
                </select>
                <button className="btn ghost icon sm" aria-label={layout === 'list' ? 'Grid view' : 'List view'} title={layout === 'list' ? 'Grid view' : 'List view'} onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}>
                  {layout === 'list' ? <LayoutGrid size={16} /> : <List size={16} />}
                </button>
              </>
            )}
          </div>

          {visible.length === 0 ? (
            <Empty icon={<Upload size={30} />} title={search ? 'No file matches' : 'Nothing here yet'}>
              {!search && <p>Drop files here, upload, paste a video URL, or let Discover look for references. Unsorted uploads land in Inbox.</p>}
            </Empty>
          ) : layout === 'grid' ? (
            <div className="scroll grow">
              <div className="grid-files">
                {visible.map((r) => (
                  <button key={r.id} className="tile" aria-selected={inspected === r.id} onClick={() => setInspected(r.id)} onDoubleClick={() => (r.kind === 'video' || r.kind === 'audio') && navigate(`${base}/review/${r.id}`)}>
                    <Thumb r={r} />
                    <span className="truncate" style={{ fontWeight: 600 }}>{r.name}</span>
                    <span className="row small muted">
                      <span className="grow">{r.duration ? fmtTime(r.duration) : r.kind}</span>
                      {r.selected && <span className="chip violet">Analyse</span>}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="table-wrap grow" role="region" aria-label="File list" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ inlineSize: 30 }}>
                      <input type="checkbox" aria-label="Check all" checked={visible.length > 0 && visible.every((r) => checked.has(r.id))} onChange={(e) => setChecked(e.target.checked ? new Set(visible.map((r) => r.id)) : new Set())} />
                    </th>
                    <th>Name</th>
                    <th>Type</th>
                    <th className="num">Duration</th>
                    <th className="num">Size</th>
                    <th>Imported</th>
                    <th title="Selected as creative evidence for analysis. Independent of the folder it is in.">Analyse</th>
                    <th title="Eligible footage for the editing agent.">Produce</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const output = r.origin === 'draft' || r.origin === 'generated';
                    const media = (r.kind === 'video' || r.kind === 'audio') && !output;
                    return (
                      <tr key={r.id} aria-selected={inspected === r.id} onClick={() => setInspected(r.id)} onDoubleClick={() => media && navigate(`${base}/review/${r.id}`)}>
                        <td onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" aria-label={`Check ${r.name}`} checked={checked.has(r.id)} onChange={() => toggleCheck(r.id)} />
                        </td>
                        <td>
                          <div className="row">
                            <Thumb r={r} />
                            <div className="col gap-4" style={{ gap: 0 }}>
                              <span className="truncate" style={{ fontWeight: 600, maxInlineSize: 320 }}>{r.name}</span>
                              <span className="row small muted">
                                {folderId === 'all' && <span>{folderName(r.folderId)}</span>}
                                {r.origin !== 'upload' && <span className={`chip ${r.origin === 'link' ? 'warn' : r.origin === 'generated' || r.origin === 'draft' ? 'violet' : 'blue'}`}>{ORIGIN_LABEL[r.origin]}</span>}
                                {!output && coverageChip(r.coverage)}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="muted">{r.kind === 'link' ? 'Link' : (r.ext || r.kind).toUpperCase()}</td>
                        <td className="num">{r.duration != null ? fmtTime(r.duration) : '—'}</td>
                        <td className="num">{fmtBytes(r.size)}</td>
                        <td className="muted">{fmtDate(r.createdAt)}</td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <button className="toggle" aria-pressed={r.selected} disabled={!media} aria-label={`${r.selected ? 'Remove' : 'Select'} ${r.name} for analysis`} title={media ? 'Select for analysis' : output ? 'Outputs are not source evidence and cannot be analysed as references' : r.kind === 'link' ? 'Acquire this link before it can be analysed' : 'Only video and audio can be analysed'} onClick={() => patch(r.id, { selected: !r.selected })}>
                            <Microscope size={14} />
                          </button>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <button className="toggle" aria-pressed={r.productionUse} disabled={!['video', 'image', 'audio'].includes(r.kind) || r.origin === 'draft'} aria-label={`${r.productionUse ? 'Remove' : 'Allow'} ${r.name} for production use`} title="Let the editing agent use this as footage" onClick={() => patch(r.id, { productionUse: !r.productionUse })}>
                            <Scissors size={14} />
                          </button>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <Menu label={`Actions for ${r.name}`} items={rowMenu(r)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {item && (
          <aside className="panel" aria-label="File details">
            <div className="panel-head">
              <h2 className="grow truncate" title={item.name}>{item.name}</h2>
              <Menu label="File actions" items={rowMenu(item)} />
            </div>
            <div className="scroll grow panel-body col gap-12">
              {item.kind === 'video' && item.file && <video key={item.id} src={`/api/resources/${item.id}/file`} controls preload="metadata" style={{ inlineSize: '100%', borderRadius: 10, background: '#14122a', maxBlockSize: 220 }} />}
              {item.kind === 'image' && <img src={`/api/resources/${item.id}/file`} alt="" style={{ inlineSize: '100%', borderRadius: 10 }} />}
              {item.kind === 'audio' && <audio src={`/api/resources/${item.id}/file`} controls style={{ inlineSize: '100%' }} />}
              {item.kind === 'link' && <Note kind="warn">This is a link only. Nothing has been downloaded, so it cannot be reviewed or analysed until it is acquired or you upload the file.</Note>}
              {item.media.playable === false && <Note kind="plain">This format does not play in browsers, so a playback copy is prepared on first play. Recognition always reads your original file.</Note>}
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '90px minmax(0,1fr)', gap: '5px 10px' }} className="small">
                <dt className="muted">Origin</dt><dd style={{ margin: 0 }}>{ORIGIN_LABEL[item.origin]}</dd>
                <dt className="muted">Folder</dt><dd style={{ margin: 0 }}>{folderName(item.folderId)}</dd>
                <dt className="muted">Format</dt><dd style={{ margin: 0 }}>{item.ext ? item.ext.toUpperCase() : '—'}{item.width ? ` · ${item.width}×${item.height}` : ''}{item.media.vcodec ? ` · ${item.media.vcodec}` : ''}</dd>
                <dt className="muted">Duration</dt><dd style={{ margin: 0 }}>{item.duration != null ? fmtTime(item.duration) : 'Unknown'}</dd>
                <dt className="muted">Size</dt><dd style={{ margin: 0 }}>{fmtBytes(item.size)}</dd>
                <dt className="muted">Imported</dt><dd style={{ margin: 0 }}>{new Date(item.createdAt).toLocaleString()}</dd>
                {item.source.creator && (<><dt className="muted">Creator</dt><dd style={{ margin: 0 }}>{item.source.creator}</dd></>)}
                {item.source.url && (<><dt className="muted">Source</dt><dd style={{ margin: 0 }} className="truncate"><a href={item.source.url} target="_blank" rel="noreferrer noopener">{PLATFORM[item.source.platform ?? ''] ?? 'Open link'}</a></dd></>)}
                {item.source.metrics && (
                  <>
                    <dt className="muted">Metrics</dt>
                    <dd style={{ margin: 0 }}>
                      {(['views', 'likes', 'comments', 'shares'] as const).map((k) => `${fmtCount(item.source.metrics![k])} ${k}`).join(' · ')}
                      <div className="muted">Snapshot from {fmtDate(item.source.retrievedAt)}. “—” means the platform did not provide it.</div>
                    </dd>
                  </>
                )}
                {item.source.label && (<><dt className="muted">Made for</dt><dd style={{ margin: 0 }}>{item.source.label}</dd></>)}
                {item.kind === 'document' && (<><dt className="muted">Contents</dt><dd style={{ margin: 0 }}>{item.textStatus === 'read' ? 'Text was read' : item.textStatus === 'empty' ? 'No readable text found' : 'Stored, not read'}</dd></>)}
              </dl>
              {(item.kind === 'video' || item.kind === 'audio') && item.origin !== 'draft' && item.origin !== 'generated' && (
                <>
                  <button className="btn primary" onClick={() => navigate(`${base}/review/${item.id}`)}>
                    <MonitorPlay size={15} /> Open in Review
                  </button>
                  <label className="check">
                    <input type="checkbox" checked={item.selected} onChange={(e) => patch(item.id, { selected: e.target.checked })} /> Selected for analysis
                  </label>
                </>
              )}
              {['video', 'image', 'audio'].includes(item.kind) && item.origin !== 'draft' && (
                <label className="check">
                  <input type="checkbox" checked={item.productionUse} onChange={(e) => patch(item.id, { productionUse: e.target.checked })} /> Footage the editing agent may use
                </label>
              )}
              {item.file && (
                <a className="btn" href={`/api/resources/${item.id}/file?download=1&original=1`}>
                  Download original
                </a>
              )}
            </div>
          </aside>
        )}
      </div>

      {dialog?.kind === 'folder' && (
        <Prompt title="New folder" label={current ? `Inside “${current.name}”` : 'At the top level'} confirm="Create" onClose={() => setDialog(null)} onSubmit={(name) => api.post<Lib>(`/projects/${project.id}/folders`, { name, parentId: current?.id ?? null }).then(lib.setData).catch(fail)} />
      )}
      {dialog?.kind === 'rename' && (
        <Prompt
          title={dialog.isFolder ? 'Rename folder' : 'Rename file'}
          label="Name"
          initial={dialog.target.name}
          hint="Renaming never breaks analysis links or source history."
          onClose={() => setDialog(null)}
          onSubmit={(name) => api.patch<Lib>(`/${dialog.isFolder ? 'folders' : 'resources'}/${dialog.target.id}`, { name }).then(lib.setData).catch(fail)}
        />
      )}
      {(dialog?.kind === 'move' || dialog?.kind === 'bulk-move') && (
        <MoveDialog
          tree={tree.filter(({ folder }) => dialog.kind === 'bulk-move' || !dialog.isFolder || folder.id !== dialog.target.id)}
          allowRoot={dialog.kind === 'move' && dialog.isFolder}
          onClose={() => setDialog(null)}
          onPick={(dest) =>
            dialog.kind === 'bulk-move'
              ? bulk('move', { folderId: dest })
              : api.patch<Lib>(`/${dialog.isFolder ? 'folders' : 'resources'}/${dialog.target.id}`, dialog.isFolder ? { parentId: dest } : { folderId: dest }).then(lib.setData).catch(fail)
          }
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDelete
          type={dialog.isFolder ? 'folder' : 'resource'}
          id={dialog.target.id}
          onClose={() => setDialog(null)}
          onDone={() => (toast('Moved to Trash.', 'Restore it from Trash at any time.'), setInspected(null), dialog.isFolder && setFolderId('all'), lib.reload())}
        />
      )}
      {dialog?.kind === 'url' && <UrlDialog onClose={() => setDialog(null)} onStarted={() => (kick(), lib.reload())} />}
      {dialog?.kind === 'discover' && <DiscoverDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function MoveDialog({ tree, allowRoot, onPick, onClose }: { tree: { folder: Folder; depth: number }[]; allowRoot: boolean; onPick: (id: string | null) => void; onClose: () => void }) {
  return (
    <Modal title="Move to…" onClose={onClose}>
      <p className="muted small">Moving keeps every analysis link and the file’s history. It does not change whether a file is selected for analysis or production.</p>
      <ul className="list tree">
        {allowRoot && (
          <li>
            <button className="list-item" onClick={() => (onPick(null), onClose())}>
              <LayoutGrid size={15} /> Top level
            </button>
          </li>
        )}
        {tree.map(({ folder, depth }) => (
          <li key={folder.id}>
            <button className={`list-item depth-${Math.min(depth, 3)}`} onClick={() => (onPick(folder.id), onClose())}>
              <FolderIcon size={15} /> {folder.name}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function UrlDialog({ onClose, onStarted }: { onClose: () => void; onStarted: () => void }) {
  const { project, base } = useProject();
  const { status } = useSystem();
  const { toast, fail } = useToast();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = Boolean(status?.tools.ytdlp);
  const acquire = async () => {
    setBusy(true);
    try {
      await api.post(`/projects/${project.id}/acquire`, { url: url.trim() });
      toast('Acquiring the video…', 'It will appear in References when the download finishes.');
      onStarted();
      onClose();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  const saveLink = () => api.post(`/projects/${project.id}/links`, { url: url.trim() }).then(() => (toast('Saved as a link only.', 'Nothing was downloaded. It cannot be analysed until it is acquired.'), onStarted(), onClose())).catch(fail);
  return (
    <Modal
      title="Acquire a video from a URL"
      onClose={onClose}
      footer={
        <>
          <button className="btn" disabled={!url.trim()} onClick={saveLink} title="Keeps the address as a reference record. Nothing is downloaded.">
            Save link only
          </button>
          <button className="btn primary" disabled={!url.trim() || !ready || busy} onClick={acquire}>
            {busy && <Spinner />} Acquire into References
          </button>
        </>
      }
    >
      <label className="field">
        <span>Link to a video page</span>
        <input className="input" data-autofocus="" type="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <small>YouTube, TikTok, Instagram and most other video sites. No search is run. The video is downloaded to this project together with its link, creator and the metrics available at that moment.</small>
      </label>
      {!ready && <Note kind="warn">Acquisition needs <b>yt-dlp</b> on this computer and it was not found (see README → Setup). You can still save the link as a record, or download the file yourself and upload it.</Note>}
      <Note kind="plain">Only publicly accessible videos can be acquired. Private, login-only or region-blocked videos are reported as unavailable — the app does not bypass access restrictions. Use references in line with the platform’s terms and the rights you have.</Note>
    </Modal>
  );
}

function DiscoverDialog({ onClose }: { onClose: () => void }) {
  const { project, tick, kick, jobFor, base } = useProject();
  const data = useData<{ runs: DiscoveryRun[]; capabilities: { acquisitionReady: boolean; platforms: { platform: string; discovery: string; verified: boolean; acquisition: string }[] } }>(`/projects/${project.id}/discovery`, [tick]);
  const { fail, toast } = useToast();
  const [instruction, setInstruction] = useState(project.brief.fields.objective?.value ?? '');
  const [region, setRegion] = useState('US');
  const [days, setDays] = useState(90);
  const job = jobFor('discovery');
  const run = data.data?.runs[0];
  const start = () => api.post(`/projects/${project.id}/discovery`, { instruction, region, days }).then(kick).catch(fail);
  const acquire = (c: Candidate) => api.post(`/projects/${project.id}/acquire`, { candidateId: c.id }).then(() => (toast('Acquiring…', 'It will appear in References.'), kick())).catch(fail);

  return (
    <Modal title="Discover references" wide onClose={onClose}>
      <div className="row wrap top">
        <label className="field grow" style={{ minInlineSize: 260 }}>
          <span>What are you looking for?</span>
          <input className="input" data-autofocus="" value={instruction} placeholder="e.g. short product demos for reusable water bottles" onChange={(e) => setInstruction(e.target.value)} onKeyDown={(e) => isSubmitEnter(e) && !job && start()} />
        </label>
        <label className="field" style={{ inlineSize: 80 }}>
          <span>Region</span>
          <input className="input" value={region} maxLength={2} onChange={(e) => setRegion(e.target.value.toUpperCase())} />
        </label>
        <label className="field" style={{ inlineSize: 120 }}>
          <span>Uploaded within</span>
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
          </select>
        </label>
        <button className="btn primary" style={{ alignSelf: 'flex-end' }} disabled={!instruction.trim() || Boolean(job)} onClick={start}>
          {job ? <Spinner /> : <Sparkles size={15} />} Find references
        </button>
      </div>
      {job && <JobStrip job={job} />}

      {data.data && (
        <details>
          <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>What Discovery can and cannot do on each platform</summary>
          <div className="table-wrap" style={{ marginBlockStart: 6 }}>
            <table className="table small">
              <thead><tr><th>Platform</th><th>Finding &amp; popularity</th><th>Acquiring the file</th></tr></thead>
              <tbody>
                {data.data.capabilities.platforms.map((p) => (
                  <tr key={p.platform}>
                    <td style={{ fontWeight: 600 }}>{PLATFORM[p.platform] ?? p.platform}</td>
                    <td>{p.discovery}</td>
                    <td>{p.acquisition}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {run && run.status === 'complete' && (
        <>
          <Note kind="plain">
            <b>How this shortlist was made.</b> {run.basis.method}
            <div className="small" style={{ marginBlockStart: 4 }}>
              <b>Scope:</b> {run.basis.scope}. <b>Searches:</b> {run.basis.queries.join(' · ')}
            </div>
            <ul className="small" style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>
              {run.basis.limits.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </Note>
          <ul className="list" style={{ gap: 6 }}>
            {run.candidates?.map((c) => (
              <li key={c.id} className="row top" style={{ padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }}>
                {c.thumb ? <img src={c.thumb} alt="" style={{ inlineSize: 96, blockSize: 54, objectFit: 'cover', borderRadius: 6 }} /> : <span className="thumb" style={{ inlineSize: 96, blockSize: 54 }}><Search size={16} /></span>}
                <div className="grow col gap-4">
                  <div className="row wrap">
                    <b>{c.title}</b>
                    <span className="chip">{PLATFORM[c.platform] ?? c.platform}</span>
                    {c.kind === 'link' && <span className="chip warn">Search link · no metrics</span>}
                  </div>
                  {c.creator && <span className="muted small">{c.creator}</span>}
                  <span className="small">{c.reason}</span>
                  {c.kind === 'verified' && (
                    <div className="row wrap small muted">
                      <span title="How well the title and description fit your task. Judged without seeing view counts.">Relevance <span className="bar"><i style={{ inlineSize: `${Math.round((c.scores.relevance ?? 0) * 100)}%` }} /></span></span>
                      <span title="Rank inside this result set only.">Popularity <span className="bar blue"><i style={{ inlineSize: `${Math.round((c.scores.popularity ?? 0) * 100)}%` }} /></span></span>
                      <span>{fmtCount(c.metrics.views)} views · {fmtCount(c.metrics.likes)} likes · {fmtCount(c.metrics.comments)} comments · {c.metrics.ageDays ?? '—'} days old</span>
                    </div>
                  )}
                </div>
                <div className="col gap-4">
                  <a className="btn sm" href={c.url} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /> Open</a>
                  {c.kind === 'verified' &&
                    (c.status === 'acquired' ? <span className="chip ok">In library</span> : c.status === 'acquiring' ? <span className="chip violet">Acquiring…</span> : (
                      <button className="btn sm primary" disabled={!data.data?.capabilities.acquisitionReady} title={data.data?.capabilities.acquisitionReady ? 'Download into References' : 'Needs yt-dlp on this computer'} onClick={() => acquire(c)}>
                        {c.status === 'failed' ? 'Retry acquire' : 'Acquire'}
                      </button>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {run && run.status !== 'complete' && run.status !== 'processing' && <Note kind="warn">The last search {run.status === 'stopped' ? 'was stopped' : 'did not finish'}. Nothing was added to the library.</Note>}
    </Modal>
  );
}

function TrashView({ onBack }: { onBack: () => void }) {
  const { project, tick, base } = useProject();
  const trash = useData<{ folders: Folder[]; resources: Resource[]; series: Series[]; videos: Video[] }>(`/projects/${project.id}/trash`, [tick]);
  const { toast, fail } = useToast();
  const [purge, setPurge] = useState<{ type: 'folder' | 'resource' | 'series' | 'video'; id: string } | null>(null);
  const [emptying, setEmptying] = useState(false);
  const restore = (type: string, id: string) => api.post<{ note?: string }>('/trash/restore', { type, id }).then((r) => (toast('Restored.', r.note), trash.reload())).catch(fail);
  const t = trash.data;
  const rows = t
    ? [
        ...t.folders.map((f) => ({ type: 'folder' as const, id: f.id, name: f.name, detail: 'Folder with its contents', at: f.trashedAt })),
        ...t.resources.map((r) => ({ type: 'resource' as const, id: r.id, name: r.name, detail: `${r.kind} · ${fmtBytes(r.size)}`, at: r.trashedAt })),
        ...t.series.map((s) => ({ type: 'series' as const, id: s.id, name: s.name, detail: 'Series', at: s.trashedAt })),
        ...t.videos.map((v) => ({ type: 'video' as const, id: v.id, name: v.title, detail: 'Planned video with its directions and storyboard', at: v.trashedAt })),
      ]
    : [];
  return (
    <div className="page">
      <div className="page-head">
        <h1>Trash</h1>
        <p className="grow">Items here are intact. Restoring brings back their recognition results and plans. Nothing is erased automatically.</p>
        <button className="btn" onClick={onBack}>Back to Library</button>
        <button className="btn danger" disabled={!rows.length} onClick={() => setEmptying(true)}>Empty Trash…</button>
      </div>
      <section className="panel grow" style={{ display: 'flex', flexDirection: 'column', minBlockSize: 0 }}>
        {!t ? <div className="center grow"><Spinner /></div> : rows.length === 0 ? (
          <Empty icon={<Trash2 size={30} />} title="Trash is empty" />
        ) : (
          <div className="table-wrap grow" role="region" aria-label="Trash" tabIndex={0}>
            <table className="table">
              <thead><tr><th>Name</th><th>What it is</th><th>Deleted</th><th /></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td style={{ fontWeight: 600 }}>{row.name}</td>
                    <td className="muted">{row.detail}</td>
                    <td className="muted">{fmtDate(row.at)}</td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn sm" onClick={() => restore(row.type, row.id)}><RotateCcw size={13} /> Restore</button>
                        <button className="btn sm danger" onClick={() => setPurge({ type: row.type, id: row.id })}>Delete permanently…</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="muted small" style={{ paddingInline: 4 }}>
        Clearing cache is different from deleting: it only removes thumbnails and playback copies, which rebuild themselves.{' '}
        <button className="btn ghost sm" onClick={() => api.post<{ freedBytes: number }>(`/projects/${project.id}/cache/clear`).then((r) => toast(`Cache cleared — ${fmtBytes(r.freedBytes)} freed.`, 'Originals, recognition results and saved work were not touched.')).catch(fail)}>Clear this project’s cache</button>
      </p>
      {purge && <ConfirmDelete type={purge.type} id={purge.id} permanent onClose={() => setPurge(null)} onDone={() => (toast('Permanently deleted.'), trash.reload())} />}
      {emptying && (
        <Modal title="Empty this project’s Trash?" onClose={() => setEmptying(false)} footer={<><button className="btn" data-autofocus="" onClick={() => setEmptying(false)}>Cancel</button><button className="btn danger primary" onClick={() => api.post(`/projects/${project.id}/trash/empty`).then(() => (toast('Trash emptied.'), setEmptying(false), trash.reload())).catch(fail)}>Delete {rows.length} item{rows.length === 1 ? '' : 's'} permanently</button></>}>
          <Note kind="bad">This cannot be undone.</Note>
          <p>Everything in this project’s Trash is erased from this computer: original files, their recognition results and corrections, and trashed plans. Other projects are not affected.</p>
        </Modal>
      )}
    </div>
  );
}
