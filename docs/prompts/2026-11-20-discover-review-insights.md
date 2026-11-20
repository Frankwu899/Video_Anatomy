# Coding prompt — Discover, Review and Insights rework (v0.2.0)

Paste everything below the line into a coding agent working in this repository.

---

You are working on **Video Anatomy** (`Frankwu899/Video_Anatomy`, branch `main`), a local-first web app (Node 22 + Express + SQLite server, React + Vite client) that helps creative professionals study reference videos and turn them into an original, shootable plan.

Before you start, read: `CLAUDE.md`, `HANDOVER.md`, `docs/PRD.md` (sections M3, M6, M7, M8), `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/PACKAGING.md`. Follow their conventions. Run `npm install` and `npm run check` first to confirm a green baseline.

## Goal

Three changes, decided by the product owner:

1. **Discover** must return real, popular, reference-worthy videos for a creative intent — not platform search links.
2. **Review** becomes a usable file browser and is where each video's **own** analysis lives.
3. **Insights** stops listing per-video reports and instead **combines** the selected references into one short, production-ready **blueprint** that feeds Plan.

The user is not here to read insights. Everything in Insights exists to produce a structure and a few techniques that become a video direction.

## Owner decisions (do not re-ask)

- **No paid search or scraping services.** TikTok and Instagram discovery must be attempted by the app itself, directly. If direct discovery is blocked or unreliable, the guaranteed fallback is: the user pastes one or many URLs and the app downloads them.
- **Downloading web videos by URL is allowed**, from any site yt-dlp supports.
- **Do not label videos as official ad / creator collaboration / paid / organic.** Drop that idea entirely.
- **Do distinguish short-form from long-form**, because their structures differ.
- **Per-video analysis lives in Review** and runs **only when the user asks**.
- **One selected reference** still produces a blueprint in the same format as a combined one.
- Blueprint format is approved: **structure → techniques → what to avoid → "Use this blueprint"**.
- Model: `gpt-6.1-sol` for reasoning and frames, `whisper-1` for speech (already the defaults).

## 1. Discover

### 1a. Guaranteed path (must ship): bulk URL dump + batch download

- Replace the single-URL dialog with a box that accepts **many URLs at once** (one per line, or pasted mixed text — extract every `http(s)` link).
- De-duplicate, show the list with per-URL status (queued, downloading, done, failed + plain reason), and download them **in sequence** into the References folder through the existing yt-dlp acquisition (`server/discovery.ts → startAcquire`).
- Capture for each: title, creator, platform, duration, width/height, views/likes/comments where yt-dlp provides them, upload date, retrieval time, and the **thumbnail** (save it as cache, not as a separate resource).
- Failures never stop the rest of the batch. A failed URL can be retried on its own.
- **Optional, off by default:** "Use my browser's login for sites that require it" → pass `--cookies-from-browser <chrome|safari|firefox>` to yt-dlp. This uses the user's own session on their own Mac; it is opt-in and explained in one sentence. Never store or transmit the cookies anywhere else.

### 1b. Discovery engine (must ship for YouTube; best-effort for TikTok/Instagram)

Flow for a request such as "cat video", "unboxing", "ED medication explainer":

1. **Plan the search** — extend the `discovery-scout` skill: from the request (and the Brief, if any) produce keywords, hashtags, related topics, and **creators known for this genre** (e.g. unboxing → Unbox Therapy, Marques Brownlee). Mark creator suggestions as the model's suggestion.
2. **Retrieve candidates** per platform (see sources below).
3. **Enrich** each candidate: thumbnail URL, title, creator, URL, views, likes, comments, upload date, duration, aspect ratio.
4. **Classify format only**: `short` (vertical or ≤ 90 s) vs `long`. No other category labels.
5. **Judge relevance** with the skill from title, description and hashtags — **without showing it the view counts**.
6. **Rank**: relevance gates first (drop clearly irrelevant), then popularity within the result set (views per day since upload, engagement per view where public). Keep the transparency note of the current implementation: state scope, retrieval time and missing metrics; never claim cross-platform comparability.

**Sources, no API keys required:**

- **YouTube:** `yt-dlp "ytsearchN:<query>" --flat-playlist --dump-json` for each planned query and each suggested creator (`"<creator> <topic>"`). Verify in a real run which fields flat entries actually return (view count, duration, channel, thumbnails); fetch full metadata only for the shortlisted top results if needed. If a YouTube Data API key is configured, keep using it as an additional source (already implemented).
- **TikTok and Instagram — best-effort direct crawl, time-boxed:**
  - First try yt-dlp's own extractors for hashtag / user / search pages where they exist (e.g. TikTok tag and user pages, Instagram tag/user pages). Record which work.
  - If those fail, try reading the **public** hashtag or search page with a headless browser (Playwright is already used for tests as an optional tool; for the shipped app, prefer the user's installed Chrome via `executablePath` rather than bundling a browser). Extract video URLs, captions, counts and thumbnails from the page.
  - Do **not** attempt to defeat CAPTCHAs, request signing or bot protection. If a platform returns a login wall, CAPTCHA, empty results or errors, stop for that platform, say so plainly in the result ("Instagram requires login for hashtag search — paste links instead"), and show the bulk-URL box.
  - **Time box this to about one working day.** If neither approach yields usable results reliably, ship YouTube discovery + bulk URL dump, document what was tried in `docs/VALIDATION.md`, and leave TikTok/Instagram discovery as an open item. Do not let this block the release.

**UI** (`web/src/pages/Library.tsx → DiscoverDialog`, or promote Discover to its own workspace if that reads better):

- Result cards: **thumbnail**, title, creator, platform, views / likes / comments / age, a **Short** or **Long** badge, and one line on why it is worth studying.
- Tabs or filter: **Short-form · Long-form**; platform filter.
- Select several → **Download selected** (batch, same pipeline as 1a). Each card also has **Open** and **Download**.
- Remove the "search link" placeholder cards for platforms that returned real results. Keep a single clear message for any platform that could not be searched.

## 2. Review — file browser

`web/src/pages/Review.tsx` (the list shown when no source is open):

- Table/list with **thumbnail**, name, platform/origin, duration, date added, short/long, recognition status, **analysis status**.
- **Sort** by date added (default newest), name, duration. **Search** by name/creator. **Filter**: not recognised · recognised · analysed · short · long.
- Opening a video keeps the current player + timeline + transcript, and adds a **Video analysis** panel (section 3).

## 3. Per-video analysis (in Review)

- Button **Analyse this video** — on demand only, never automatic. Requires recognition; if missing, offer "Recognise and analyse" with the existing cost estimate.
- New skill `skills/video-analysis/SKILL.md` (one call per video), output kept short:
  - `format`: short | long
  - `structure`: 3–7 beats, each `{ label, role, startS, endS }`
  - `techniques`: max 3, each `{ name, whatItDoes, startS, quote }` — one sentence each
  - `hook`, `cta`: one line each, or "none"
  - `limits`: only material gaps (e.g. "no speech", "sparse frames")
- Store per resource in a new table (e.g. `video_analyses`: resource_id, version, status, result_json, evidence_fingerprint, created_at). Newest successful row is current; failures never replace it. If the user later corrects evidence, mark the analysis "evidence changed — re-run?" but keep it.
- Citations open the timeline at the moment (reuse the existing `?t=&q=` mechanism).
- Exported and imported with the project (add the table to `PROJECT_TABLES`).

## 4. Insights — the blueprint

`server/creative.ts → startAnalysis` and `web/src/pages/Insights.tsx` are rewritten.

**Input:** the references the user selects (1 or more). For any without a current video analysis, say how many will be analysed first and run them (with Stop), then synthesise. Synthesis takes the **video analyses as input**, plus at most short evidence excerpts at cited moments — not the full transcripts of every video.

**Step 1 — classify the set** (in the synthesis skill, verified in code where possible):
- `single` — one reference.
- `series` — same creator and same format/structure → extract the shared formula.
- `mixed` — different creators or approaches → keep what genuinely recurs across sources (cite each), keep real differences as alternative options, and synthesise a new structure none of them has alone.
- If short and long videos are mixed, warn and offer to split; do not average their structures.

**Step 2 — produce the blueprint** (new skill `skills/blueprint-synthesis/SKILL.md`, replacing `reference-analysis` for this purpose):

- `setType`, `format`, one-sentence `summary`
- `structure`: ordered beats `{ label, purpose, share (percent of runtime) or seconds, guidance }`, each with source citations
- `techniques`: 3–5, each `{ name, howToUse, why, citations[] }`
- `avoid`: up to 3 short items
- `options`: only for `mixed` — e.g. "Open on the result (A, C) or on the problem (B)"
- `limits`: one line, only if material

**UI:** short. Structure as a horizontal flow with timing; techniques as compact cards with citation chips; avoid and options as short lists. No per-video sections on this page — link to each video's analysis in Review instead. Primary action **Use this blueprint** → opens Plan with the blueprint attached to the chosen or a new Video.

**Plan integration:** `insightsFor()` in `server/creative.ts` and the `creative-direction` skill take the **blueprint** (structure + techniques + avoid) instead of the old insight list. A direction must state which blueprint beats and techniques it uses. Keep the rule that no product facts are invented.

Keep old `analyses` rows readable or migrate them; do not crash on existing projects.

## Constraints that still apply

- One skill = one validated model call; enforce rules in code after the call (clamp times, verify cited resources/moments, cap counts).
- Long work is a job with progress and Stop; nothing replays after restart; paid results are never cache.
- Plain-language errors with a recovery step.
- Glassmorphism styling and existing components; follow Modern Web Guidance (`docs/DEVELOPMENT.md`).
- Mac package rules (`docs/PACKAGING.md`): bash 3.2 compatible scripts, `${name}` before non-ASCII, optional tools never block setup. If a headless browser is used, it must be optional: the app still starts and Discover still works for YouTube without it.

## Tests and validation

- Behaviour tests (Demo provider, no network) for: bulk URL parsing/de-dup and per-URL failure isolation; ranking (relevance gate beats raw views; short/long split); Review sort/filter; per-video analysis on demand, storage, reuse, "evidence changed" flag, export/import; synthesis for `single`, `series`, `mixed`, and short+long mixed warning; Plan directions receive the blueprint.
- Extend the Demo provider for the two new skills.
- Extend `npm run smoke:provider` to run per-video analysis and blueprint synthesis with `gpt-6.1-sol`, and run it once.
- On a machine with network access, run real YouTube discovery and real downloads for 5 URLs each from YouTube, TikTok and Instagram; record results (and whatever TikTok/Instagram crawling achieved) in `docs/VALIDATION.md`. Never claim a source works without a real run.
- `npm run check` green; browser smoke test updated and passing.

## Delivery

- Small, logical commits (Conventional Commits). Update `CHANGELOG.md`, `HANDOVER.md`, `docs/VALIDATION.md`, `docs/ARCHITECTURE.md`, and the README feature table.
- Bump version to **0.2.0** and build the Mac zip with `npm run package:mac`.
- Report back: what shipped, what was verified by which kind of test, what TikTok/Instagram crawling achieved, and any open decisions.

## Out of scope

Ad/sponsorship labels; paid data services; bypassing CAPTCHAs, logins or bot protection; voice-over generation; Higgsfield testing; Windows packaging.
