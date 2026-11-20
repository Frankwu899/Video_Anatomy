import { Activity, AudioLines, ChevronLeft, Clapperboard, Compass, FolderOpen, Lightbulb, ListVideo, MessageSquareText, MonitorPlay, Settings as SettingsIcon, Square, Trash2 } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import type { Job, Project, SystemStatus } from '../../shared/types.ts';
import { api, useData } from './api.ts';
import { Home } from './pages/Home.tsx';
import { BriefPage } from './pages/Brief.tsx';
import { LibraryPage } from './pages/Library.tsx';
import { DiscoverPage } from './pages/Discover.tsx';
import { ReviewPage } from './pages/Review.tsx';
import { InsightsPage } from './pages/Insights.tsx';
import { PlanPage } from './pages/Plan.tsx';
import { ProducePage } from './pages/Produce.tsx';
import { SettingsDialog } from './pages/Settings.tsx';
import { InlineEdit, Menu, Note, Spinner, useToast } from './ui.tsx';

// ---------- System status (provider, tools) ----------

const SystemContext = createContext<{ status: SystemStatus | null; reload: () => void; openSettings: () => void }>({ status: null, reload: () => undefined, openSettings: () => undefined });
export const useSystem = () => useContext(SystemContext);

// ---------- Project context: project, live jobs, change counter ----------

interface ProjectCtx {
  project: Project;
  /** Absolute path of this project, for links: `${base}/library`. */
  base: string;
  reloadProject: () => void;
  jobs: Job[];
  /** Increments whenever a job starts or settles; pages reload on it. */
  tick: number;
  /** Call after starting a job so polling speeds up immediately. */
  kick: () => void;
  jobFor: (type: string, targetId?: string) => Job | undefined;
  stop: (jobId: string) => void;
}
const ProjectContext = createContext<ProjectCtx | null>(null);
export const useProject = () => useContext(ProjectContext)!;

export function App() {
  const system = useData<SystemStatus>('/system/status');
  const [settings, setSettings] = useState(false);
  const value = useMemo(() => ({ status: system.data, reload: system.reload, openSettings: () => setSettings(true) }), [system.data, system.reload]);
  return (
    <SystemContext.Provider value={value}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/p/:projectId/*" element={<ProjectShell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {settings && (
        <SettingsDialog
          onClose={() => {
            setSettings(false);
            system.reload();
          }}
        />
      )}
    </SystemContext.Provider>
  );
}

export function ProviderChip() {
  const { status, openSettings } = useSystem();
  if (!status) return null;
  if (status.provider === 'mock')
    return (
      <button className="chip warn" onClick={openSettings} title="AI outputs are synthetic placeholders. Nothing is sent to a provider and nothing is charged.">
        Demo mode · synthetic AI
      </button>
    );
  if (status.provider === 'none')
    return (
      <button className="chip bad" onClick={openSettings}>
        AI not connected
      </button>
    );
  return (
    <button className="chip ok" onClick={openSettings} title={`Text: ${status.models.text} · Transcription: ${status.models.transcribe}`}>
      OpenAI connected
    </button>
  );
}

const NAV = [
  { to: 'brief', label: 'Brief', icon: MessageSquareText },
  { to: 'discover', label: 'Discover', icon: Compass },
  { to: 'library', label: 'Library', icon: FolderOpen },
  { to: 'review', label: 'Review', icon: MonitorPlay },
  { to: 'insights', label: 'Insights', icon: Lightbulb },
  { to: 'plan', label: 'Plan', icon: ListVideo },
  { to: 'produce', label: 'Produce', icon: Clapperboard, optional: true },
];

function ProjectShell() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const { fail } = useToast();
  const { status, openSettings } = useSystem();
  const loaded = useData<{ project: Project; interrupted: Job[] }>(`/projects/${projectId}`);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [tick, setTick] = useState(0);
  const signature = useRef('');
  const timer = useRef<number | undefined>(undefined);

  const poll = useCallback(async () => {
    window.clearTimeout(timer.current);
    let active = false;
    try {
      const next = await api.get<Job[]>(`/projects/${projectId}/jobs`);
      const sig = next.map((j) => `${j.id}:${j.status}`).join('|');
      if (sig !== signature.current) {
        signature.current = sig;
        setTick((t) => t + 1);
      }
      setJobs(next);
      active = next.some((j) => j.status === 'processing');
    } catch {
      /* the next poll will retry */
    }
    timer.current = window.setTimeout(poll, active ? 1200 : 6000);
  }, [projectId]);

  useEffect(() => {
    void poll();
    return () => window.clearTimeout(timer.current);
  }, [poll]);

  const ctx = useMemo<ProjectCtx | null>(() => {
    if (!loaded.data) return null;
    return {
      project: loaded.data.project,
      base: `/p/${projectId}`,
      reloadProject: loaded.reload,
      jobs,
      tick,
      kick: () => void poll(),
      jobFor: (type, targetId) => jobs.find((j) => j.status === 'processing' && j.type === type && (!targetId || j.targetId === targetId)),
      stop: (jobId) => {
        api.post(`/jobs/${jobId}/stop`).then(() => poll()).catch(fail);
      },
    };
  }, [loaded.data, loaded.reload, jobs, tick, poll, fail, projectId]);

  if (loaded.error)
    return (
      <div className="home">
        <Note kind="bad">
          {loaded.error.message} <Link to="/">Back to projects</Link>
        </Note>
      </div>
    );
  if (!ctx) return <div className="home center"><Spinner /></div>;

  const { project } = ctx;
  const active = jobs.filter((j) => j.status === 'processing');
  const interrupted = loaded.data!.interrupted;

  return (
    <ProjectContext.Provider value={ctx}>
      <div className="shell">
        <header className="topbar glass">
          <Link to="/" className="btn ghost icon sm" aria-label="All projects" title="All projects">
            <ChevronLeft size={18} />
          </Link>
          <span className="brand-mark" aria-hidden>
            <AudioLines size={15} />
          </span>
          <div className="grow row" style={{ minInlineSize: 0 }}>
            <InlineEdit
              label="project name"
              className="truncate"
              value={project.name}
              onSave={(name) => name && api.patch(`/projects/${project.id}`, { name }).then(loaded.reload).catch(fail)}
            />
            {project.trashedAt && <span className="chip bad">In Trash</span>}
          </div>
          {active.length > 0 && (
            <Menu
              className="btn sm"
              label="Activity"
              items={active.map((j) => ({ label: `Stop: ${j.label}`, icon: <Square size={13} />, onSelect: () => ctx.stop(j.id) }))}
            >
              <Spinner /> {active.length === 1 ? active[0].label : `${active.length} tasks running`}
            </Menu>
          )}
          <ProviderChip />
          <button className="btn ghost icon sm" aria-label="Settings" title="Settings" onClick={openSettings}>
            <SettingsIcon size={17} />
          </button>
        </header>

        <nav className="rail glass" aria-label="Project workspaces">
          {NAV.map(({ to, label, icon: Icon, optional }) => (
            <NavLink key={to} to={`${ctx.base}/${to}`} className={({ isActive }) => (isActive ? 'active' : '')} title={optional ? `${label} (optional)` : label}>
              <Icon size={17} />
              <span>{label}</span>
              {optional && <i className="step" aria-hidden>optional</i>}
            </NavLink>
          ))}
          <div className="rail-sep" />
          <NavLink to={`${ctx.base}/library?view=trash`} className={() => ''} title="Trash">
            <Trash2 size={17} />
            <span>Trash</span>
          </NavLink>
          <div className="grow" />
          <button className="rail-item" onClick={() => navigate('/')} title="All projects">
            <Activity size={17} />
            <span>All projects</span>
          </button>
        </nav>

        <main className="main">
          {status && !status.tools.ffmpeg && (
            <Note kind="warn">
              ffmpeg was not found on this computer, so playback previews, recognition and rendering are unavailable. Install it and run <code>npm run doctor</code>.
            </Note>
          )}
          {interrupted.length > 0 && (
            <Note kind="warn">
              <div className="row between wrap">
                <span>
                  {interrupted.length === 1 ? `“${interrupted[0].label}” was` : `${interrupted.length} tasks were`} interrupted when the app closed. Nothing was restarted automatically — completed parts are kept, and
                  you can resume from the item itself.
                </span>
                <button className="btn sm" onClick={() => Promise.all(interrupted.map((j) => api.post(`/jobs/${j.id}/dismiss`))).then(loaded.reload)}>
                  Dismiss
                </button>
              </div>
            </Note>
          )}
          <Routes>
            <Route index element={<Navigate to={`${ctx.base}/brief`} replace />} />
            <Route path="brief" element={<BriefPage />} />
            <Route path="discover" element={<DiscoverPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="review/:resourceId?" element={<ReviewPage />} />
            <Route path="insights" element={<InsightsPage />} />
            <Route path="plan/:videoId?" element={<PlanPage />} />
            <Route path="produce/:videoId?" element={<ProducePage />} />
            <Route path="*" element={<Navigate to={`${ctx.base}/brief`} replace />} />
          </Routes>
        </main>
      </div>
    </ProjectContext.Provider>
  );
}

/** Shared "this job is running" strip with progress and Stop. */
export function JobStrip({ job }: { job: Job | undefined }) {
  const { stop } = useProject();
  if (!job) return null;
  return (
    <div className="note plain" style={{ alignItems: 'center' }}>
      <Spinner />
      <div className="grow col gap-4">
        <span>
          {job.label}
          {job.message ? ` — ${job.message}` : ''}
        </span>
        <div className="progress" aria-hidden>
          <i style={{ inlineSize: `${Math.round(job.progress * 100)}%` }} />
        </div>
      </div>
      <button className="btn sm" onClick={() => stop(job.id)}>
        <Square size={12} /> Stop
      </button>
    </div>
  );
}

/** Explains why an AI action is unavailable and how to fix it. */
export function NeedsProvider({ children }: { children?: React.ReactNode }) {
  const { status, openSettings } = useSystem();
  if (!status || status.provider !== 'none') return null;
  return (
    <Note kind="warn">
      <div className="row between wrap">
        <span>{children ?? 'This step uses an AI provider.'} Add an OpenAI key, or turn on Demo mode to try the workflow with synthetic results.</span>
        <button className="btn sm" onClick={openSettings}>
          Open Settings
        </button>
      </div>
    </Note>
  );
}
