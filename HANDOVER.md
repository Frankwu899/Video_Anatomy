# Handover

For whoever continues this work — a person, or a coding agent on another machine. Written 19 November 2026.

## Where things are

- Repository: `Frankwu899/Video_Anatomy`, branch `main` (the same commits are on `claude/epic-thompson-ccyppg`).
- Start here: `README.md`, then `CLAUDE.md` (rules for coding agents), `docs/PRD.md` (requirements), `docs/VALIDATION.md` (what is and is not proven).

```bash
git clone https://github.com/Frankwu899/Video_Anatomy.git
```

```bash
cd Video_Anatomy && npm install && npm run doctor
```

```bash
npm run dev
```

## State

- The full PRD workflow is built: Brief, Library, Review, Insights, Plan, Produce.
- 40 automated tests and a browser smoke test pass. OpenAI was run for real on a short synthetic clip with `gpt-6.1-sol` (the owner's model) and `whisper-1`.
- **Never run against the real service:** Higgsfield generation, YouTube Discovery, yt-dlp downloads.
- Mac package: `npm run package:mac` → `release/Video-Anatomy-<version>-mac.zip`. Standard in `docs/PACKAGING.md`.

## Decisions already made by the owner

- Keep the MIT licence.
- Model: `gpt-6.1-sol`.
- Downloading web videos by URL is allowed, from any site.
- Higgsfield: only plan credits are confirmed; API access is unknown. Generation testing is deferred.
- Every zip for teammates must contain a readme, a setup/environment check that installs what is missing, and the software.

## Next piece of work

The agreed coding prompt for v0.2.0 (Discover, Review, Insights rework) is `docs/prompts/2026-11-20-discover-review-insights.md`.

## Open items, most useful first

1. **Confirm the Mac zip opens the app on a real Mac.** 0.1.0 could not be opened by double-click. With 0.1.1 the owner ran both scripts but no browser appeared; the cause is unknown because the Mac was not connected to the session. The real cause turned out to be a bash 3.2 bug in Setup (`tool?: unbound variable`), fixed in 0.1.3. 0.1.2+ also shows a READY line with the address and writes `~/Library/Application Support/Video Anatomy/last-start.log` — ask for that log if it still fails.
2. Run recognition and analysis on real, permitted footage (English and Chinese, with music) and have a professional judge the insights. See `docs/VALIDATION.md`.
3. Install yt-dlp and try real URL downloads; add a YouTube Data API key and try Discovery.
4. Test Higgsfield generation once API access is settled. Fallback: generate on the website, upload clips into Production Assets.
5. On GitHub, set `main` as the default branch (Settings → Branches).
6. Not built: narration (text-to-speech) in drafts; Windows package; Apple signing.

## Things that are easy to get wrong

- The OpenAI key used for the cloud test is stored in a cloud environment, not in the repo. On a Mac, enter a key in the app's Settings (or `.env`).
- App data on a packaged Mac install lives in `~/Library/Application Support/Video Anatomy/`, not in the unzipped folder. A developer checkout uses `./data`.
- After changing the model or any `skills/*/SKILL.md`, run `npm run smoke:provider` (real, paid calls). A stronger model changed intake behaviour once already.
