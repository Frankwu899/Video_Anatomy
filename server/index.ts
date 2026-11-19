import { DATA_DIR, PORT, providerName } from './config.ts';
import { createApp } from './app.ts';
import { tools } from './media.ts';

const app = createApp();
// Bound to this computer only. Nothing is exposed to the network.
app.listen(PORT, '127.0.0.1', () => {
  const t = tools();
  console.log(`\n  Video Anatomy  →  http://localhost:${PORT}\n`);
  console.log(`  Project data   ${DATA_DIR}`);
  console.log(`  AI provider    ${providerName() === 'none' ? 'not configured (add a key in Settings, or enable Demo mode)' : providerName()}`);
  console.log(`  ffmpeg         ${t.ffmpeg ?? 'NOT FOUND — media features are unavailable (run `npm run doctor`)'}`);
  console.log(`  yt-dlp         ${t.ytdlp ?? 'not found — paste-a-URL acquisition is unavailable'}\n`);
});
