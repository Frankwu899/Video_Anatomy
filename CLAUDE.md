# Video Anatomy — notes for coding agents

- Requirements live in `docs/PRD.md`. What is and is not verified lives in `docs/VALIDATION.md`; keep it truthful when behaviour changes.
- Before pushing: `npm run check`.
- **Packaged releases follow `docs/PACKAGING.md`.** Any zip handed to the team contains a plain `README.txt`, a setup/environment check that installs what is missing, a start command, and the software in `app/`. Build with `npm run package:all` (Mac and Windows); do not hand-assemble zips. Windows scripts must stay Windows PowerShell 5.1 compatible and plain ASCII.
- The owner's model is `gpt-6.1-sol`. After changing models or a skill, run `npm run smoke:provider` (real, paid OpenAI calls). After changing Discover, run `npm run check:discovery` (real searches; needs yt-dlp).
- Discover never works around CAPTCHAs, request signing or logins; the only login used is the person's own browser session when they opt in.
- Conventions: `docs/DEVELOPMENT.md`.
