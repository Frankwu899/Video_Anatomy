import fs from 'node:fs';
import { creds, DATA_DIR, models, providerName } from '../server/config.ts';
import { tools } from '../server/media.ts';

/** `npm run doctor` — checks what this computer can do. Makes no network calls and spends nothing. */

const t = tools(true);
const ok = (label: string, pass: boolean, detail: string, fix = '') => console.log(`${pass ? '  ✓' : '  ✗'} ${label.padEnd(22)} ${detail}${!pass && fix ? `\n      → ${fix}` : ''}`);

console.log('\nVideo Anatomy — environment check\n');
const major = Number(process.versions.node.split('.')[0]);
ok('Node.js', major >= 22, process.versions.node, 'Install Node.js 22.13 or newer.');
ok('ffmpeg', Boolean(t.ffmpeg), t.ffmpeg ?? 'not found', 'macOS: brew install ffmpeg · Windows: winget install Gyan.FFmpeg · Linux: sudo apt install ffmpeg');
ok('ffprobe', Boolean(t.ffprobe), t.ffprobe ?? 'not found', 'Installed together with ffmpeg.');
ok('Text burn-in', t.drawtext && Boolean(t.font), t.drawtext ? (t.font ?? 'no font found') : 'ffmpeg has no drawtext filter', 'Optional. Drafts render without on-screen text. Set VA_FONT_FILE to a .ttf to enable it.');
ok('yt-dlp', Boolean(t.ytdlp), t.ytdlp ?? 'not found', 'Optional (paste-a-URL acquisition). macOS: brew install yt-dlp · others: pipx install yt-dlp');
ok('Data folder', true, `${DATA_DIR}${fs.existsSync(DATA_DIR) ? '' : ' (created on first run)'}`);
console.log('');
ok('AI provider', providerName() !== 'none', providerName() === 'none' ? 'not configured' : `${providerName()} · text ${models().text} · transcription ${models().transcribe}`, 'Add OPENAI_API_KEY to .env or enter it in Settings. Demo mode works without a key.');
ok('Higgsfield', Boolean(creds.higgsfieldId() && creds.higgsfieldSecret()), creds.higgsfieldId() ? 'key pair set' : 'not connected', 'Optional (AI video generation). Add HF_API_KEY and HF_API_SECRET.');
ok('YouTube Data API', Boolean(creds.youtube()), creds.youtube() ? 'key set' : 'not set', 'Optional (Discovery metrics and trending chart). Add YOUTUBE_API_KEY.');
console.log('');
