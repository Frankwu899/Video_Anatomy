import { AlertTriangle, Info, MoreHorizontal, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { TrashImpact } from '../../shared/types.ts';
import { api, ApiError } from './api.ts';

/**
 * Enter pressed to submit — never while an IME is composing (Chinese, Japanese, Korean input),
 * where Enter confirms a candidate. keyCode 229 covers Safari, which can report
 * isComposing=false on the confirming keydown.
 */
export const isSubmitEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229;

/**
 * Arrow-key navigation for a role="tablist": selection follows focus (Modern Web Guidance → tabs).
 * Tabs use roving tabindex: the selected tab is 0, the others -1.
 */
export function tabKeys(e: React.KeyboardEvent<HTMLElement>) {
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)')];
  const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0 || !tabs.length) return;
  e.preventDefault();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  tabs[next].click();
}

// ---------- Toasts ----------

interface Toast {
  id: number;
  message: string;
  detail?: string;
  bad?: boolean;
}

const ToastContext = createContext<{ toast: (message: string, detail?: string) => void; fail: (err: unknown) => void }>({ toast: () => undefined, fail: () => undefined });
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = next.current++;
    setToasts((all) => [...all.slice(-3), { ...t, id }]);
    window.setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), t.bad ? 9000 : 4500);
  }, []);
  const toast = useCallback((message: string, detail?: string) => push({ message, detail }), [push]);
  // Errors are shown in plain language with the recovery step the server suggests.
  const fail = useCallback((err: unknown) => push({ message: err instanceof Error ? err.message : 'Something went wrong.', detail: err instanceof ApiError ? err.recovery : undefined, bad: true }), [push]);
  return (
    <ToastContext.Provider value={{ toast, fail }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.bad ? 'bad' : ''}`}>
            <div className="grow">
              <p>{t.message}</p>
              {t.detail && <p>{t.detail}</p>}
            </div>
            <button aria-label="Dismiss" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---------- Modal (native <dialog>) ----------

export function Modal({ title, onClose, children, footer, wide, guard }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; guard?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // showModal() focuses the first focusable element (the close button). Move focus to the
    // control the dialog is about: the first field, or the safe action in a destructive confirmation.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    // Light dismiss where `closedby` is not supported yet (progressive enhancement).
    if (guard || 'closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const down = (e: PointerEvent) => (pressedOutside = outside(e));
    const up = (e: PointerEvent) => pressedOutside && outside(e) && dialog.close();
    dialog.addEventListener('pointerdown', down);
    dialog.addEventListener('pointerup', up);
    return () => {
      dialog.removeEventListener('pointerdown', down);
      dialog.removeEventListener('pointerup', up);
    };
  }, [guard]);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} aria-labelledby={titleId} onClose={onClose} {...({ closedby: guard ? 'closerequest' : 'any' } as object)}>
      <div className="modal-head">
        <h2 id={titleId} className="grow">
          {title}
        </h2>
        <button className="btn ghost icon sm" aria-label="Close" onClick={() => ref.current?.close()}>
          <X size={16} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </dialog>
  );
}

// ---------- Menu (Popover API) ----------

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
  disabled?: boolean;
}

export function Menu({ items, label = 'More actions', children, className = 'btn ghost icon sm' }: { items: MenuItem[]; label?: string; children?: ReactNode; className?: string }) {
  const id = useId();
  const pop = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const place = (e: React.ToggleEvent<HTMLDivElement>) => {
    if (e.newState !== 'open' || !pop.current || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const el = pop.current;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
    el.style.top = `${r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  };
  return (
    <>
      <button ref={trigger} className={className} aria-label={children ? undefined : label} popoverTarget={id} onClick={(e) => e.stopPropagation()}>
        {children ?? <MoreHorizontal size={16} />}
      </button>
      <div ref={pop} id={id} popover="auto" className="menu" role="menu" onToggle={place} onClick={(e) => e.stopPropagation()}>
        {items.map((item) => (
          <div key={item.label}>
            {item.separatorBefore && <hr />}
            <button
              role="menuitem"
              className={item.danger ? 'danger' : ''}
              disabled={item.disabled}
              onClick={() => {
                pop.current?.hidePopover();
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------- Small pieces ----------

export function Note({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'bad' | 'plain'; children: ReactNode }) {
  return (
    <div className={`note ${kind === 'info' ? '' : kind}`}>
      {kind === 'warn' || kind === 'bad' ? <AlertTriangle size={15} /> : <Info size={15} />}
      <div className="grow">{children}</div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export const Spinner = () => <span className="spinner" role="progressbar" aria-label="Working" />;

export function Prompt({ title, label, initial = '', confirm = 'Save', multiline, hint, onSubmit, onClose }: { title: string; label: string; initial?: string; confirm?: string; multiline?: boolean; hint?: string; onSubmit: (value: string) => void | Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(initial);
  const submit = async () => {
    await onSubmit(value.trim());
    onClose();
  };
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit}>
            {confirm}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{label}</span>
        {multiline ? (
          <textarea className="textarea" data-autofocus="" rows={4} value={value} onChange={(e) => setValue(e.target.value)} />
        ) : (
          <input className="input" data-autofocus="" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => isSubmitEnter(e) && submit()} />
        )}
        {hint && <small>{hint}</small>}
      </label>
    </Modal>
  );
}

/**
 * Delete confirmation that explains consequences before anything happens.
 * `permanent` switches to the irreversible wording and action.
 */
export function ConfirmDelete({ type, id, permanent, onDone, onClose }: { type: 'project' | 'folder' | 'resource' | 'series' | 'video'; id: string; permanent?: boolean; onDone: (note?: string) => void; onClose: () => void }) {
  const [impact, setImpact] = useState<TrashImpact | null>(null);
  const [seriesVideos, setSeriesVideos] = useState<'keep' | 'trash'>('keep');
  const [busy, setBusy] = useState(false);
  const { fail } = useToast();
  useEffect(() => {
    api.get<TrashImpact>(`/trash/impact?type=${type}&id=${id}`).then(setImpact).catch((e) => {
      fail(e);
      onClose();
    });
  }, [type, id, fail, onClose]);
  const act = async () => {
    setBusy(true);
    try {
      const out = permanent ? await api.post('/trash/purge', { type, id }) : await api.post<{ note?: string }>('/trash/move', { type, id, seriesVideos });
      onDone(out?.note);
      onClose();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={impact ? (permanent ? impact.title.replace('Delete', 'Permanently delete') : impact.title) : 'Delete?'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" data-autofocus="" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn danger ${permanent ? 'primary' : ''}`} disabled={!impact || busy} onClick={act}>
            {permanent ? 'Delete permanently' : 'Move to Trash'}
          </button>
        </>
      }
    >
      {!impact ? (
        <Spinner />
      ) : permanent ? (
        <>
          <Note kind="bad">This cannot be undone.</Note>
          <ul style={{ margin: 0, paddingInlineStart: 18 }}>
            {impact.permanentLines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      ) : (
        <>
          {impact.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
          {type === 'series' && (
            <div className="col gap-4" role="radiogroup" aria-label="What happens to the videos in this series">
              <label className="check">
                <input type="radio" name="sv" checked={seriesVideos === 'keep'} onChange={() => setSeriesVideos('keep')} /> Keep its videos as standalone videos
              </label>
              <label className="check">
                <input type="radio" name="sv" checked={seriesVideos === 'trash'} onChange={() => setSeriesVideos('trash')} /> Move its videos to Trash with the series
              </label>
            </div>
          )}
          <p className="muted small">Nothing is erased until you delete it permanently from Trash.</p>
        </>
      )}
    </Modal>
  );
}

/** Editable text that saves on blur / Enter. Used for titles and Brief values. */
export function InlineEdit({ value, onSave, placeholder = 'Add…', multiline, className = '', label }: { value: string; onSave: (v: string) => void; placeholder?: string; multiline?: boolean; className?: string; label: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    setEditing(false);
    if (draft.trim() !== value) onSave(draft.trim());
  };
  if (!editing)
    return (
      <button className={`btn ghost ${className}`} style={{ justifyContent: 'flex-start', whiteSpace: 'pre-wrap', textAlign: 'start', fontWeight: 'inherit', minBlockSize: 26, padding: '2px 6px', marginInlineStart: -6, overflowWrap: 'anywhere' }} aria-label={`Edit ${label}`} onClick={() => setEditing(true)}>
        {value || <span className="muted">{placeholder}</span>}
      </button>
    );
  return multiline ? (
    <textarea className="textarea" autoFocus aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Escape' && (setDraft(value), setEditing(false))} />
  ) : (
    <input
      className="input"
      autoFocus
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (isSubmitEnter(e)) commit();
        if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
      }}
    />
  );
}
