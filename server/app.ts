import fs from 'node:fs';
import path from 'node:path';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { ensureDirs, limits, paths } from './config.ts';
import { HttpError, openDb } from './db.ts';
import { markInterrupted, plainError } from './jobs.ts';
import { coreRoutes } from './routes/core.ts';
import { workRoutes } from './routes/work.ts';

export function createApp() {
  ensureDirs();
  openDb();
  // Nothing resumes by itself after a restart: unfinished work is marked interrupted.
  markInterrupted();
  // Leftover temp files from a previous run are safe to remove.
  for (const f of fs.readdirSync(paths.tmp)) fs.rmSync(path.join(paths.tmp, f), { recursive: true, force: true });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Local-first: the API only answers this computer's own pages. Checking Host as well as
  // Origin stops another website from reaching the app through DNS rebinding.
  // To share through a tunnel, list its hostname in VA_ALLOWED_HOSTS (and add access control there).
  const allowed = new Set(['localhost', '127.0.0.1', '[::1]', '::1', ...(process.env.VA_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)]);
  app.use('/api', (req, res, next) => {
    const hostOf = (value: string | undefined) => {
      try {
        return value ? new URL(value.includes('://') ? value : `http://${value}`).hostname.toLowerCase() : '';
      } catch {
        return '?';
      }
    };
    const origin = req.headers.origin;
    if (!allowed.has(hostOf(req.headers.host)) || (origin && !allowed.has(hostOf(origin))))
      return res.status(403).json({ error: 'This local app only accepts requests from its own pages.', recovery: 'Open it at http://localhost on this computer, or add the hostname to VA_ALLOWED_HOSTS.' });
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const api = Router();
  coreRoutes(api);
  workRoutes(api);
  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  if (fs.existsSync(path.join(paths.dist, 'index.html'))) {
    app.use(express.static(paths.dist, { maxAge: '1h', index: false, dotfiles: 'allow' }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(paths.dist, 'index.html'), { dotfiles: 'allow', headers: { 'Cache-Control': 'no-cache' } }));
  } else {
    app.get('/', (_req, res) => res.type('text/plain').send('Video Anatomy API is running. Build the web app with `npm run build`, or use `npm run dev`.'));
  }

  // Plain-language errors with a recovery hint; technical detail stays in the server log.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, recovery: err.recovery });
    if (err instanceof multer.MulterError)
      return res.status(413).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `This file is larger than the ${limits.maxUploadMb} MB limit.` : 'The upload could not be accepted.', recovery: 'Trim or compress the file, or raise VA_MAX_UPLOAD_MB.' });
    console.error(err);
    res.status(500).json({ error: plainError(err), recovery: 'Nothing was lost. Try again; if it keeps happening, check the terminal running the app.' });
  });
  return app;
}
