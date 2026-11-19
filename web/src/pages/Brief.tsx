import { ArrowUp, Check, FileText, Paperclip, RotateCcw, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BRIEF_FIELDS, type Brief, type Message, type Proposal } from '../../../shared/types.ts';
import { api, useData } from '../api.ts';
import { NeedsProvider, useProject } from '../App.tsx';
import { Empty, InlineEdit, Note, Spinner, useToast, isSubmitEnter } from '../ui.tsx';

interface Intake {
  brief: Brief;
  messages: Message[];
  proposals: Proposal[];
  budget: { default: number; asked: number; remaining: number };
  attachmentsFolder: string;
}

const fieldLabel = (key: string) => BRIEF_FIELDS.find((f) => f.key === key)?.label ?? key;

export function BriefPage() {
  const { project, tick, kick, reloadProject, base } = useProject();
  const intake = useData<Intake>(`/projects/${project.id}/intake`, [tick]);
  const { fail, toast } = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const data = intake.data;
  const pending = data?.messages.find((m) => m.status === 'pending');

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [data?.messages.length, pending?.id]);

  const apply = (next: Intake) => {
    intake.setData(next);
    reloadProject();
  };

  const send = async (deeper = false) => {
    if (sending || pending) return;
    const body = deeper && !text.trim() ? 'Ask me what else matters.' : text.trim();
    if (!body && !files.length) return;
    const form = new FormData();
    form.set('text', body);
    if (deeper) form.set('deeper', '1');
    for (const f of files) form.append('files', f);
    setSending(true);
    try {
      intake.setData(await api.post<Intake>(`/projects/${project.id}/intake/messages`, form));
      setText('');
      setFiles([]);
      kick();
    } catch (e) {
      fail(e);
    } finally {
      setSending(false);
    }
  };

  const stop = () => pending && api.post(`/messages/${pending.id}/stop`).then(() => intake.reload()).catch(fail);
  const retry = (m: Message) => api.post<Intake>(`/messages/${m.id}/retry`).then((next) => (intake.setData(next), kick())).catch(fail);

  if (!data) return <div className="page center"><Spinner /></div>;

  const adopted = data.brief.fields;
  const copied = Object.values(adopted).some((v) => v.copiedFrom);
  const lastDone = [...data.messages].reverse().find((m) => m.role === 'assistant' && m.status === 'complete');

  return (
    <div className="page">
      <div className="page-head">
        <h1>Brief</h1>
        <p className="grow">Describe the assignment or attach it. A Brief is optional — you can go straight to references.</p>
      </div>
      <NeedsProvider>The conversation uses an AI provider. You can still type the Brief by hand on the right.</NeedsProvider>
      <div className="split" style={{ gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1fr)' }}>
        <section className="panel" aria-label="Assignment conversation">
          <div className="scroll grow">
            {data.messages.length === 0 ? (
              <Empty icon={<FileText size={30} />} title="Tell me about the video">
                <p>Paste the brief, attach a Word, PDF or Excel file, or write a couple of lines. I ask at most {data.budget.default} questions before giving you a draft to review — fewer if the material already answers them.</p>
              </Empty>
            ) : (
              <div className="chat">
                {data.messages.map((m) =>
                  m.role === 'user' ? (
                    <div key={m.id} className="msg user">
                      {m.content}
                      {m.attachments.map((a) => (
                        <div key={a.resourceId} className="small" style={{ marginBlockStart: 4, opacity: 0.92 }}>
                          <Paperclip size={11} /> {a.name} — {a.textStatus === 'read' ? 'read' : a.textStatus === 'empty' ? 'no readable text' : 'stored, not read'}
                          {a.note && <div>{a.note}</div>}
                        </div>
                      ))}
                    </div>
                  ) : m.status === 'pending' ? (
                    <div key={m.id} className="msg assistant row">
                      <Spinner /> Reading your assignment…
                    </div>
                  ) : m.status === 'complete' ? (
                    <div key={m.id} className="msg assistant">
                      {m.content}
                      {m === lastDone && (m.meta.openItems?.length ?? 0) > 0 && (
                        <div className="small muted" style={{ marginBlockStart: 6 }}>
                          Still open (not blocking): {m.meta.openItems!.join(' · ')}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div key={m.id} className="msg assistant off">
                      <div>{m.status === 'stopped' ? 'Stopped. Your message is saved and nothing was changed.' : m.status === 'interrupted' ? 'Interrupted when the app closed. Your message is saved.' : (m.meta.error ?? 'That did not work.')}</div>
                      <button className="btn sm" style={{ marginBlockStart: 6 }} onClick={() => retry(m)}>
                        <RotateCcw size={12} /> Try again
                      </button>
                    </div>
                  ),
                )}
                <div ref={end} />
              </div>
            )}
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              aria-label="Message"
              placeholder="Describe the assignment, paste the brief, or answer the question…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends; Shift+Enter adds a line. IME composition (Chinese input) never sends.
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (isSubmitEnter(e)) void send();
                }
              }}
            />
            {files.length > 0 && (
              <div className="row wrap">
                {files.map((f, i) => (
                  <span key={`${f.name}-${i}`} className="chip">
                    <Paperclip size={11} /> {f.name}
                    <button type="button" className="btn ghost icon sm" style={{ minBlockSize: 16, minInlineSize: 16, padding: 0 }} aria-label={`Remove ${f.name}`} onClick={() => setFiles((all) => all.filter((_, n) => n !== i))}>
                      <X size={11} />
                    </button>
                  </span>
                ))}
                <span className="muted small">Saved to {data.attachmentsFolder} in the Library.</span>
              </div>
            )}
            <div className="row">
              <button type="button" className="btn ghost sm" onClick={() => fileInput.current?.click()}>
                <Paperclip size={14} /> Attach
              </button>
              <input ref={fileInput} type="file" multiple hidden accept=".docx,.pdf,.xlsx,.txt,.md,.csv,.doc,.xls,.pptx" onChange={(e) => (setFiles((all) => [...all, ...Array.from(e.target.files ?? [])]), (e.target.value = ''))} />
              <span className="muted small grow">Reads .docx, .pdf, .xlsx, .txt. Other files are stored but not read.</span>
              {data.messages.length > 0 && !pending && (
                <button type="button" className="btn ghost sm" onClick={() => send(true)} title="Ask one more clarifying question, beyond the default limit">
                  Ask me more
                </button>
              )}
              {/* Stop takes the place of Send while a reply is being generated. */}
              {pending ? (
                <button type="button" className="btn icon" aria-label="Stop generating" title="Stop" onClick={stop}>
                  <Square size={14} />
                </button>
              ) : (
                <button type="submit" className="btn primary icon" aria-label="Send" title="Send" disabled={sending || (!text.trim() && !files.length)}>
                  <ArrowUp size={16} />
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="panel" aria-label="Brief review">
          <div className="panel-head">
            <h2 className="grow">Brief</h2>
            <span className="muted small">{Object.keys(adopted).length} adopted</span>
          </div>
          <div className="scroll grow panel-body col gap-16">
            {copied && (
              <Note>
                <div className="row between wrap">
                  <span>Context copied from “{Object.values(adopted).find((v) => v.copiedFrom)!.copiedFrom}”. Check it still applies to this assignment.</span>
                  <button className="btn sm" onClick={() => api.post<Intake>(`/projects/${project.id}/brief/review`).then(apply).catch(fail)}>
                    <Check size={13} /> Looks right
                  </button>
                </div>
              </Note>
            )}

            {data.proposals.length > 0 && (
              <div className="col">
                <div className="row between">
                  <h3>To review ({data.proposals.length})</h3>
                  <span className="muted small">Nothing here is used until you adopt it.</span>
                </div>
                {data.proposals.map((p) => (
                  <ProposalCard key={p.id} proposal={p} onChange={apply} />
                ))}
              </div>
            )}

            {(['assignment', 'context'] as const).map((group) => (
              <div key={group} className="col gap-4">
                <div className="row between">
                  <h3>{group === 'assignment' ? 'This assignment' : 'Brand & product context'}</h3>
                  <span className="muted small">{group === 'context' ? 'Reusable in other projects' : 'Stays with this project'}</span>
                </div>
                <div>
                  {BRIEF_FIELDS.filter((f) => f.group === group).map((f) => {
                    const v = adopted[f.key];
                    return (
                      <div key={f.key} className="brief-row">
                        <span className="label" title={f.hint}>
                          {f.label}
                        </span>
                        <div className="col gap-4">
                          <InlineEdit
                            label={f.label}
                            multiline
                            value={v?.value ?? ''}
                            placeholder={f.hint}
                            onSave={(value) => api.put<Intake>(`/projects/${project.id}/brief/${f.key}`, { value }).then((next) => (apply(next), toast(value ? `${f.label} saved.` : `${f.label} cleared.`))).catch(fail)}
                          />
                          {v && <span className="muted small">{v.copiedFrom ? `Copied from “${v.copiedFrom}” — not yet reviewed` : v.source}</span>}
                        </div>
                        {f.key === 'claims' && v ? <span className="chip warn" title="You allowed these claims. That is permission to use them, not proof they are true.">Permitted, not verified</span> : <span />}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            <p className="muted small">
              Ready to move on? <Link to={`${base}/library`}>Add references</Link> or <Link to={`${base}/plan`}>plan a video</Link>. Changing adopted values later flags existing plans for review; it never deletes them.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

function ProposalCard({ proposal: p, onChange }: { proposal: Proposal; onChange: (next: Intake) => void }) {
  const [value, setValue] = useState(p.value);
  const { fail } = useToast();
  useEffect(() => setValue(p.value), [p.value]);
  return (
    <div className={`proposal ${p.kind === 'recommendation' ? 'rec' : ''}`}>
      <div className="row between wrap">
        <b>{fieldLabel(p.field)}</b>
        {p.kind === 'recommendation' ? <span className="chip violet" title="A suggestion from the assistant — not a fact about your brand or product.">Assistant suggestion</span> : <span className="chip blue">From: {p.source}</span>}
      </div>
      <textarea className="textarea" style={{ minBlockSize: 34 }} rows={1} aria-label={`Proposed ${fieldLabel(p.field)}`} value={value} onChange={(e) => setValue(e.target.value)} />
      {p.rationale && <span className="muted small">{p.rationale}</span>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost sm" onClick={() => api.del<Intake>(`/proposals/${p.id}`).then(onChange).catch(fail)}>
          Dismiss
        </button>
        <button className="btn primary sm" disabled={!value.trim()} onClick={() => api.post<Intake>(`/proposals/${p.id}/adopt`, { value: value.trim() }).then(onChange).catch(fail)}>
          <Check size={13} /> Adopt
        </button>
      </div>
    </div>
  );
}
