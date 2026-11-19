# Video Anatomy — notes for coding agents

- Requirements live in `docs/PRD.md`. What is and is not verified lives in `docs/VALIDATION.md`; keep it truthful when behaviour changes.
- Before pushing: `npm run check`.
- **Packaged releases follow `docs/PACKAGING.md`.** Any zip handed to the team contains a plain `README.txt`, a setup/environment check that installs what is missing, a start command, and the software in `app/`. Build with `npm run package:mac`; do not hand-assemble zips.
- The owner's model is `gpt-6.1-sol`. After changing models or a skill, run `npm run smoke:provider` (real, paid OpenAI calls).
- Conventions: `docs/DEVELOPMENT.md`.
