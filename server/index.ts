import { DATA_DIR, PORT, providerName } from './config.ts';
import { createApp } from './app.ts';
import { tools } from './media.ts';

const app = createApp();
// Bound to this computer only. Nothing is exposed to the network.
const server = app.listen(PORT, '127.0.0.1', (err?: Error) => {
  // Express 5 reports listen failures here; the 'error' handler below explains them.
  if (err) return;
  const t = tools();
  console.log(`\n  Video Anatomy  →  http://localhost:${PORT}\n`);
  console.log(`  Project data   ${DATA_DIR}`);
  console.log(`  AI provider    ${providerName() === 'none' ? 'not configured (add a key in Settings, or enable Demo mode)' : providerName()}`);
  console.log(`  ffmpeg         ${t.ffmpeg ?? 'NOT FOUND — media features are unavailable (run `npm run doctor`)'}`);
  console.log(`  yt-dlp         ${t.ytdlp ?? 'not found — paste-a-URL acquisition is unavailable'}\n`);
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE')
    console.error(`\n  Port ${PORT} is already in use by another program.\n  If Video Anatomy is already open in another window, use that one (http://localhost:${PORT}).\n  Otherwise quit the other program, or start with a different port: PORT=4318\n`);
  else console.error(`\n  Video Anatomy could not start: ${err.message}\n`);
  process.exit(1);
});
