import { Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, useData } from '../api.ts';
import { useSystem } from '../App.tsx';
import { Modal, Note, Spinner, useToast } from '../ui.tsx';

interface SettingsInfo {
  models: { text: string; vision: string; transcribe: string };
  higgsfield: { baseUrl: string; model: string; ready: boolean };
  demoMode: boolean;
  envManaged: { openai: boolean; higgsfield: boolean; youtube: boolean; provider: string | null };
}

const Tool = ({ ok, label, detail }: { ok: boolean; label: string; detail: string }) => (
  <div className="row top">
    {ok ? <Check size={15} color="var(--ok)" style={{ marginBlockStart: 2 }} /> : <X size={15} color="var(--bad)" style={{ marginBlockStart: 2 }} />}
    <div className="grow">
      <b>{label}</b> <span className="muted small pre">{detail}</span>
    </div>
  </div>
);

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { status, reload } = useSystem();
  const info = useData<SettingsInfo>('/system/settings');
  const { toast, fail } = useToast();
  const [openai, setOpenai] = useState('');
  const [hfId, setHfId] = useState('');
  const [hfSecret, setHfSecret] = useState('');
  const [youtube, setYoutube] = useState('');
  const [models, setModels] = useState({ text: '', vision: '', transcribe: '' });
  const [hfModel, setHfModel] = useState('');
  const [demo, setDemo] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; message: string } | 'running' | null>(null);

  useEffect(() => {
    if (!info.data) return;
    setModels(info.data.models);
    setHfModel(info.data.higgsfield.model);
    setDemo(info.data.demoMode);
  }, [info.data]);

  const save = async (extra: Record<string, unknown> = {}) => {
    const body: Record<string, unknown> = { models, higgsfield: { textToVideoModel: hfModel }, demoMode: demo, ...extra };
    // Blank key fields mean "leave as is", so a saved key is never wiped by accident.
    if (openai) body.openaiApiKey = openai;
    if (hfId) body.higgsfieldKeyId = hfId;
    if (hfSecret) body.higgsfieldKeySecret = hfSecret;
    if (youtube) body.youtubeApiKey = youtube;
    await api.put('/system/settings', body);
    setOpenai('');
    setHfId('');
    setHfSecret('');
    setYoutube('');
    reload();
    info.reload();
  };

  const saveAndClose = () => save().then(() => (toast('Settings saved.'), onClose())).catch(fail);
  const runTest = async () => {
    setTest('running');
    try {
      await save();
      setTest(await api.post('/system/test-openai'));
    } catch (e) {
      fail(e);
      setTest(null);
    }
  };
  const clear = (key: string, label: string) => api.put('/system/settings', { [key]: '', ...(key === 'higgsfieldKeyId' ? { higgsfieldKeySecret: '' } : {}) }).then(() => (toast(`${label} removed from this computer.`), reload(), info.reload())).catch(fail);

  const env = info.data?.envManaged;
  const KeyState = ({ set, managed, onClear }: { set: boolean; managed?: boolean; onClear: () => void }) =>
    set ? (
      <span className="row small">
        <span className="chip ok">Saved</span>
        {managed ? <span className="muted">set in .env</span> : <button className="btn ghost sm" onClick={onClear}>Remove</button>}
      </span>
    ) : (
      <span className="chip">Not set</span>
    );

  return (
    <Modal title="Settings" wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={saveAndClose}>Save</button></>}>
      {!status || !info.data ? (
        <Spinner />
      ) : (
        <>
          <Note kind="plain">
            Keys are stored only on this computer (<code>{status.dataDir}/settings.json</code>) and are sent only to the provider they belong to. They are never part of a project export.
          </Note>

          <section className="col">
            <div className="row between">
              <h3>OpenAI — conversation, recognition, analysis, planning</h3>
              <KeyState set={status.keys.openai} managed={env?.openai} onClear={() => clear('openaiApiKey', 'OpenAI key')} />
            </div>
            <div className="row">
              <input className="input" type="password" autoComplete="off" aria-label="OpenAI API key" placeholder={status.keys.openai ? 'Enter a new key to replace the saved one' : 'sk-…'} value={openai} onChange={(e) => setOpenai(e.target.value)} />
              <button className="btn" onClick={runTest} disabled={test === 'running' || (!openai && !status.keys.openai)} title="Checks the key and model names. Generates nothing and costs nothing.">
                {test === 'running' ? <Spinner /> : null} Test
              </button>
            </div>
            {test && test !== 'running' && <Note kind={test.ok ? 'info' : 'warn'}>{test.message}</Note>}
            <div className="row wrap">
              {(['text', 'vision', 'transcribe'] as const).map((k) => (
                <label key={k} className="field grow" style={{ minInlineSize: 150 }}>
                  <span>{k === 'text' ? 'Reasoning model' : k === 'vision' ? 'Frame-reading model' : 'Transcription model'}</span>
                  <input className="input mono" value={models[k]} onChange={(e) => setModels((m) => ({ ...m, [k]: e.target.value }))} />
                </label>
              ))}
            </div>
            <small className="muted">Transcription uses segment timestamps with <code>whisper-1</code>. Other transcription models return text only; the app then labels timing as approximate.</small>
            <label className="check">
              <input type="checkbox" checked={demo} disabled={env?.provider === 'mock'} onChange={(e) => setDemo(e.target.checked)} />
              <span>
                <b>Demo mode</b> — use synthetic placeholder results instead of a provider. Nothing is sent or charged. Outputs are labelled “(demo)”.
              </span>
            </label>
          </section>
          <hr className="divider" />

          <section className="col">
            <div className="row between">
              <h3>Higgsfield — optional AI video generation</h3>
              <KeyState set={status.keys.higgsfield} managed={env?.higgsfield} onClear={() => clear('higgsfieldKeyId', 'Higgsfield key pair')} />
            </div>
            <div className="row wrap">
              <input className="input grow" type="password" autoComplete="off" aria-label="Higgsfield API key ID" placeholder="API key ID" value={hfId} onChange={(e) => setHfId(e.target.value)} />
              <input className="input grow" type="password" autoComplete="off" aria-label="Higgsfield API key secret" placeholder="API key secret" value={hfSecret} onChange={(e) => setHfSecret(e.target.value)} />
            </div>
            <label className="field">
              <span>Text-to-video model path</span>
              <input className="input mono" value={hfModel} onChange={(e) => setHfModel(e.target.value)} />
              <small>The path after <code>api.higgsfield.ai/</code> on the model’s page in the Higgsfield API docs.</small>
            </label>
            <Note kind="warn">
              The Higgsfield API has its own key pair and its own balance. According to Higgsfield’s documentation, monthly credits from a website subscription are not spent by API requests — check your API dashboard before relying on them.
            </Note>
          </section>
          <hr className="divider" />

          <section className="col">
            <div className="row between">
              <h3>YouTube Data API — optional Discovery metrics</h3>
              <KeyState set={status.keys.youtube} managed={env?.youtube} onClear={() => clear('youtubeApiKey', 'YouTube key')} />
            </div>
            <input className="input" type="password" autoComplete="off" aria-label="YouTube Data API key" placeholder="API key (free daily quota from Google Cloud)" value={youtube} onChange={(e) => setYoutube(e.target.value)} />
          </section>
          <hr className="divider" />

          <section className="col gap-4">
            <h3>This computer</h3>
            <Tool ok={Boolean(status.tools.ffmpeg)} label="ffmpeg" detail={status.tools.ffmpeg ?? 'Not found — needed for previews, recognition and rendering.'} />
            <Tool ok={status.tools.drawtext} label="On-screen text in drafts" detail={status.tools.drawtext ? 'Available' : 'Unavailable — drafts render without burned-in text.'} />
            <Tool ok={Boolean(status.tools.ytdlp)} label="yt-dlp" detail={status.tools.ytdlp ?? 'Not found — needed only to acquire a video from a pasted URL.'} />
            <p className="muted small">
              Uploads up to {status.limits.maxUploadMb} MB. Audio is transcribed in {Math.round(status.limits.audioChunkS / 60)}-minute sections; up to {status.limits.maxFrames} frames are sampled per video. Version {status.version}.
            </p>
          </section>
        </>
      )}
    </Modal>
  );
}
