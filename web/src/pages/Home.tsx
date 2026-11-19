import { AudioLines, Copy, Download, FolderInput, Layers, Pencil, Plus, RotateCcw, Search, Settings as SettingsIcon, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BRIEF_FIELDS, type Project } from '../../../shared/types.ts';
import { api, fmtDate, useData } from '../api.ts';
import { ProviderChip, useSystem } from '../App.tsx';
import { ConfirmDelete, Empty, Menu, Modal, Note, Prompt, useToast } from '../ui.tsx';

type Row = Project & { counts: { files: number; videos: number } };

const ORIGIN: Record<string, string> = { context: 'From context', duplicate: 'Duplicate', import: 'Imported' };

export function Home() {
  const [search, setSearch] = useState('');
  const [showTrash, setShowTrash] = useState(false);
  const projects = useData<Row[]>(`/projects?trashed=${showTrash ? 1 : 0}&q=${encodeURIComponent(search)}`);
  const { status, openSettings } = useSystem();
  const { toast, fail } = useToast();
  const navigate = useNavigate();
  const [creating, setCreating] = useState<{ sourceId?: string } | null>(null);
  const [renaming, setRenaming] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<{ row: Row; permanent: boolean } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const importArchive = async (file: File) => {
    const form = new FormData();
    form.set('file', file);
    try {
      const out = await api.post<{ projectId: string; name: string }>('/projects/import', form);
      toast(`Imported “${out.name}”.`);
      navigate(`/p/${out.projectId}`);
    } catch (e) {
      fail(e);
    }
  };

  const rows = projects.data ?? [];

  return (
    <div className="home">
      <header className="topbar glass">
        <span className="brand">
          <span className="brand-mark" aria-hidden>
            <AudioLines size={15} />
          </span>
          Video Anatomy
        </span>
        <div className="grow" />
        <ProviderChip />
        <button className="btn ghost icon sm" aria-label="Settings" title="Settings" onClick={openSettings}>
          <SettingsIcon size={17} />
        </button>
      </header>

      {status?.provider === 'none' && (
        <Note>
          <div className="row between wrap">
            <span>Connect an AI provider to analyse references and draft plans — or turn on Demo mode to click through the whole workflow with synthetic results, at no cost.</span>
            <button className="btn sm" onClick={openSettings}>
              Open Settings
            </button>
          </div>
        </Note>
      )}

      <div className="row wrap">
        <h1 className="grow">{showTrash ? 'Trash' : 'Projects'}</h1>
        <label className="row" style={{ position: 'relative' }}>
          <span className="sr-only">Search projects</span>
          <Search size={15} style={{ position: 'absolute', insetInlineStart: 10, color: 'var(--ink-3)' }} />
          <input className="input" style={{ paddingInlineStart: 30, inlineSize: 220 }} placeholder="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button className="btn" onClick={() => setShowTrash((v) => !v)} aria-pressed={showTrash}>
          <Trash2 size={15} /> {showTrash ? 'Back to projects' : 'Trash'}
        </button>
        {!showTrash && (
          <>
            <button className="btn" onClick={() => importInput.current?.click()} title="Import a .vaproject.tar archive exported from this app">
              <Upload size={15} /> Import
            </button>
            <input ref={importInput} type="file" accept=".tar" hidden onChange={(e) => e.target.files?.[0] && importArchive(e.target.files[0]).then(() => (e.target.value = ''))} />
            <button className="btn primary" onClick={() => setCreating({})}>
              <Plus size={16} /> New project
            </button>
          </>
        )}
      </div>

      {showTrash && rows.length > 0 && <p className="muted">Projects here are intact and can be restored. Deleting permanently erases their files from this computer.</p>}

      {rows.length === 0 && !projects.loading ? (
        <div className="panel">
          {showTrash ? (
            <Empty icon={<Trash2 size={30} />} title="Trash is empty" />
          ) : search ? (
            <Empty icon={<Search size={30} />} title={`No project matches “${search}”`} />
          ) : (
            <Empty icon={<Layers size={34} />} title="Start with whatever you have">
              <p>A finished brief, a reference you want to learn from, or just an idea. Nothing is required up front — add context when it helps.</p>
              <button className="btn primary" onClick={() => setCreating({})}>
                <Plus size={16} /> New project
              </button>
            </Empty>
          )}
        </div>
      ) : (
        <div className="cards">
          {rows.map((p) => (
            <article key={p.id} className="panel card">
              <div className="row top">
                <h3 className="grow">
                  {showTrash ? p.name : (
                    <Link to={`/p/${p.id}`} className="stretch" style={{ color: 'inherit', textDecoration: 'none' }}>
                      {p.name}
                    </Link>
                  )}
                </h3>
                <span className="above">
                  <Menu
                    label={`Actions for ${p.name}`}
                    items={
                      showTrash
                        ? [
                            { label: 'Restore', icon: <RotateCcw size={14} />, onSelect: () => api.post<{ note?: string }>('/trash/restore', { type: 'project', id: p.id }).then((r) => (toast('Project restored.', r.note), projects.reload())).catch(fail) },
                            { label: 'Delete permanently…', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => setDeleting({ row: p, permanent: true }) },
                          ]
                        : [
                            { label: 'Rename', icon: <Pencil size={14} />, onSelect: () => setRenaming(p) },
                            { label: 'New project from this context…', icon: <FolderInput size={14} />, onSelect: () => setCreating({ sourceId: p.id }) },
                            { label: 'Duplicate everything', icon: <Copy size={14} />, onSelect: () => api.post(`/projects/${p.id}/duplicate`).then(() => (toast('Full copy created.', 'Sources, plans and outputs were copied. The two projects are independent.'), projects.reload())).catch(fail) },
                            { label: 'Export archive', icon: <Download size={14} />, onSelect: () => (window.location.href = `/api/projects/${p.id}/export`) },
                            { label: 'Move to Trash…', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => setDeleting({ row: p, permanent: false }) },
                          ]
                    }
                  />
                </span>
              </div>
              <p className="muted small truncate">{p.brief.fields.product?.value || p.brief.fields.brand?.value || p.brief.fields.objective?.value || 'No brief yet'}</p>
              <div className="row wrap small muted">
                {ORIGIN[p.origin.kind] && <span className="chip violet" title={p.origin.fromName ? `From “${p.origin.fromName}”` : undefined}>{ORIGIN[p.origin.kind]}</span>}
                <span>{p.counts.files} file{p.counts.files === 1 ? '' : 's'}</span>
                <span>·</span>
                <span>{p.counts.videos} planned</span>
                <span className="grow" />
                <span>{fmtDate(showTrash ? p.trashedAt : p.updatedAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="grow" />
      <p className="muted small">
        Everything is stored on this computer in <code>{status?.dataDir ?? 'data/'}</code>. Back it up by copying that folder, or export a single project as an archive. API keys are never included in an archive.
      </p>

      {creating && <NewProject projects={rows.filter((p) => !p.trashedAt)} sourceId={creating.sourceId} onClose={() => setCreating(null)} />}
      {renaming && <Prompt title="Rename project" label="Name" initial={renaming.name} onClose={() => setRenaming(null)} onSubmit={(name) => (name ? api.patch(`/projects/${renaming.id}`, { name }).then(projects.reload).catch(fail) : undefined)} />}
      {deleting && <ConfirmDelete type="project" id={deleting.row.id} permanent={deleting.permanent} onClose={() => setDeleting(null)} onDone={() => (toast(deleting.permanent ? 'Project permanently deleted.' : 'Moved to Trash.'), projects.reload())} />}
    </div>
  );
}

function NewProject({ projects, sourceId, onClose }: { projects: Row[]; sourceId?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const { fail } = useToast();
  const [name, setName] = useState('');
  const [source, setSource] = useState(sourceId ?? '');
  const withContext = projects.filter((p) => BRIEF_FIELDS.some((f) => f.group === 'context' && p.brief.fields[f.key]));
  const chosen = projects.find((p) => p.id === source);
  const contextFields = BRIEF_FIELDS.filter((f) => f.group === 'context' && chosen?.brief.fields[f.key]);
  const [skip, setSkip] = useState<Set<string>>(new Set());

  const create = async () => {
    try {
      const project = await api.post<Project>('/projects', { name: name.trim() || 'Untitled project', sourceProjectId: source || undefined, contextKeys: source ? contextFields.filter((f) => !skip.has(f.key)).map((f) => f.key) : undefined });
      navigate(`/p/${project.id}/brief`);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Modal
      title="New project"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={create}>
            Create project
          </button>
        </>
      }
    >
      <label className="field">
        <span>Name</span>
        <input className="input" autoFocus value={name} placeholder="e.g. Spring bottle launch" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && create()} />
      </label>
      <label className="field">
        <span>Start from</span>
        <select className="select" value={source} onChange={(e) => (setSource(e.target.value), setSkip(new Set()))}>
          <option value="">A blank project</option>
          {withContext.map((p) => (
            <option key={p.id} value={p.id}>
              Brand / product context of “{p.name}”
            </option>
          ))}
        </select>
        {!withContext.length && <small>Once a project has brand or product context, you can reuse it here.</small>}
      </label>
      {chosen && (
        <>
          <div className="col gap-4">
            <h3>Copied into the new project</h3>
            {contextFields.map((f) => (
              <label key={f.key} className="check" style={{ alignItems: 'flex-start' }}>
                <input type="checkbox" style={{ marginBlockStart: 3 }} checked={!skip.has(f.key)} onChange={(e) => setSkip((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.key); else n.add(f.key); return n; })} />
                <span>
                  <b>{f.label}:</b> {chosen.brief.fields[f.key].value}
                </span>
              </label>
            ))}
          </div>
          <Note kind="plain">
            <b>Not copied:</b> this assignment’s objective, audience, platform, dates and permitted claims; the conversation; sources; analyses; approvals; plans and outputs. The two projects stay independent — editing one never changes the other.
          </Note>
        </>
      )}
    </Modal>
  );
}
