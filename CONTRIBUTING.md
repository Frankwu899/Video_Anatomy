# Contributing

Thanks for helping with Video Anatomy. This is a course project, so the process is light.

## Getting set up

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). In short: Node 22.13+, ffmpeg, `npm install`, `npm run dev`. Turn on Demo mode to work without API keys.

## Making a change

1. Branch from `main`: `feat/…`, `fix/…`, `docs/…`.
2. Keep the change focused. If it alters what a user sees or what is stored, say so in the pull request.
3. Run `npm run check` before pushing.
4. Open a pull request using the template.

## What reviewers look for

- **Requirements first.** Behaviour should trace to [docs/PRD.md](docs/PRD.md). If you are changing a requirement, change the document in the same pull request.
- **Honest states.** New AI or network features need a clear behaviour when the provider is missing, fails, is stopped, or returns something partial.
- **No silent spending.** Nothing may start a paid request the user did not ask for, and nothing may repeat one that already succeeded.
- **Tests that prove the rule.** New rules about saving, recovery or deletion come with a test in `tests/`. Use the Demo provider; do not call real providers from tests.
- **Claims match evidence.** If a pull request says something works, say how you know: automated test, real provider run, or observed by hand. Update [docs/VALIDATION.md](docs/VALIDATION.md) when that changes.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org): `feat(web): …`, `fix(server): …`, `docs: …`, `test: …`, `chore: …`. Explain *why* in the body when it is not obvious.

## Secrets

Never commit `.env`, `data/`, or anything containing a key. `data/` and `.env` are ignored by git; keep it that way.
