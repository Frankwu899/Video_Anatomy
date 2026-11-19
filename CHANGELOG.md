# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.3] — 2026-11-19

### Fixed

- Mac setup crashed with `tool?: unbound variable` on macOS's built-in bash 3.2 before installing yt-dlp and the app's components, so the app never started. Fixed, and the build now refuses scripts with the same pattern.
- yt-dlp is optional: if it cannot be installed, setup continues and the app starts.

## [0.1.2] — 2026-11-19

### Fixed

- Mac package: the browser did not appear after starting. Start now waits up to 90 seconds, shows a green READY line with the address to open, falls back to Safari, says clearly if the app could not start, and keeps a log at `~/Library/Application Support/Video Anatomy/last-start.log`.

## [0.1.1] — 2026-11-19

### Fixed

- Mac package: the command files could not be opened by double-click on the owner's Mac. The first start now runs from Terminal (`bash` + drag the file), and the scripts clear the macOS quarantine flag and restore run permission so double-click works afterwards.

### Changed

- Default model is `gpt-6.1-sol`; URL acquisition accepts any web video page; tools are found by scanning PATH.

## [0.1.0] — 2026-11-19

First working version of the local-first workflow.

### Added

- Projects with search, rename, full duplication, context-only reuse, Trash, and export/import archives.
- Brief conversation using a bounded grill-me intake skill: at most two proactive questions, explicit adoption, Stop and Retry.
- Library with nested folders, list and grid views, search, sort, multi-select, link-only records, and complete Trash behaviour with stated consequences.
- Recognition in resumable parts: transcript, on-screen text and sampled-frame notes, with coverage states and targeted retry.
- Source Review with a shared-playhead evidence timeline, transcript search, and corrections that keep the original wording.
- Insights: structure flow, key insights with labelled basis, and citations that open the source moment.
- Planning: topic suggestions as a preview, optional Series, two directions with per-version approval, Storyboard Sheet with autosave, immutable saved versions and CSV export.
- Optional AI production: an editing agent that plans, validates and renders drafts with ffmpeg and revises them on request; Higgsfield text-to-video generation per shot.
- Discovery with YouTube search, the platform's most-popular chart and public metrics; labelled search links for TikTok and Instagram; paste-a-URL acquisition through yt-dlp.
- Demo mode: a synthetic provider for trying the workflow without credentials or cost.
- Behaviour tests for the PRD acceptance scenarios, a browser smoke test, and a real-provider smoke test (`npm run smoke:provider`).

### Not yet verified

- Calls to Higgsfield, the YouTube Data API and yt-dlp have not been run.
- OpenAI has been run once, on a short synthetic-speech clip. Real footage has not been benchmarked. See `docs/VALIDATION.md`.
