# Video Anatomy

**Understand reference videos, develop an original direction, and hand off a shootable storyboard — in one local-first workspace.**

Video Anatomy is a course project (COMM586). It is for marketers, agency strategists, producers and creators who already know the vocabulary and want less transfer between tools: bring references in, see *how* they work against the actual footage, turn that into your own direction, and export a Storyboard Sheet a crew can prepare from. Generating clips and assembling a draft video are optional extras.

![Review: player, evidence timeline and the video’s own analysis](docs/images/review-timeline.jpg)

> Screenshots show **Demo mode** with synthetic test footage and placeholder AI text.

---

## What works today

| Area | Status |
| --- | --- |
| Projects, reusable brand/product context, duplicate, Trash, export/import | Built and covered by automated tests |
| Brief conversation with a bounded "grill-me" intake (max two proactive questions) | Built; budget enforced by the server and tested. Run once against OpenAI |
| Library: folders, list/grid, search, sort, multi-select, upload, link records | Built and tested |
| Recognition: transcript, on-screen text, sampled-frame notes, partial results, targeted retry | Built and tested. Run once against OpenAI on a short clip with known content: transcript and captions complete. **Not benchmarked on real footage** |
| Review: file browser (sort, search, filters), shared-playhead timeline, corrections that keep the original | Built; browser-tested |
| Review: per-video analysis on request — structure, up to 3 techniques, hook, CTA | Built and tested; run against OpenAI (`gpt-6.1-sol`) on clips with known content. **Quality not yet judged by a professional** |
| Insights: one blueprint from one or many references — single, series or mixed; structure, techniques, avoid, options | Built and tested; real `gpt-6.1-sol` run combined two creators’ different structures with every citation on real evidence |
| Plan: topics, optional Series, directions built on the attached blueprint, per-version approval, Storyboard Sheet, CSV | Built and tested end to end; run against OpenAI |
| Produce: editing agent (plan → validate → render) with revisions | Built; rendering tested with real ffmpeg; planning and one revision run once against OpenAI |
| Produce: AI video generation through Higgsfield | Written from Higgsfield's API docs. **Never called — unverified** |
| Discover: popular, relevant videos for what you want to make — YouTube search, hashtag Shorts and creator tabs; TikTok creators’ videos; short- and long-form apart | Built and tested; **real searches run** with good results. Instagram needs “Use my browser’s login” |
| Bulk download: paste many links, each with its own status and retry (any site yt-dlp supports) | Built and tested against a stand-in. **Real downloads not yet verified** — run `npm run check:discovery` on a Mac |

The distinction matters: a passing test with a synthetic provider proves the workflow, storage and recovery rules. One real run on a 20-second clip proves the OpenAI integration works. Neither says how well it handles your footage, whether the analysis is good, or anything about Higgsfield, YouTube, TikTok or Instagram. See [docs/VALIDATION.md](docs/VALIDATION.md) for exactly what was and was not exercised, and a short checklist for your first real-provider run.

## Download for Mac or Windows

People who just want to use the app do not need any of the developer steps below. `npm run package:all` builds a Mac zip and a Windows zip. Each contains a plain `README.txt`, a **Setup** environment check that installs whatever is missing (Node.js, ffmpeg, yt-dlp — no administrator rights needed on Windows), and a **Start Video Anatomy** launcher. See [docs/PACKAGING.md](docs/PACKAGING.md).

## Quick start (developers)

Requirements: **Node.js 22.13+** and **ffmpeg** on your PATH.

```bash
git clone https://github.com/Frankwu899/Video_Anatomy.git
```

```bash
cd Video_Anatomy
```

```bash
npm install
```

```bash
npm run doctor
```

```bash
npm start
```

Open <http://localhost:4317>. The app only listens on your own computer.

To look around before spending anything, open **Settings → Demo mode**. Every AI step then returns clearly labelled synthetic output and nothing is sent to a provider.

### Installing the media tools

| Tool | Needed for | macOS | Windows | Linux |
| --- | --- | --- | --- | --- |
| ffmpeg | Previews, recognition, rendering drafts | `brew install ffmpeg` | `winget install Gyan.FFmpeg` | `sudo apt install ffmpeg` |
| yt-dlp | Discover, and downloading videos from links | `brew install yt-dlp` | `winget install yt-dlp.yt-dlp` | `pipx install yt-dlp` |

### Connecting providers

Enter keys in the app under **Settings**, or copy `.env.example` to `.env`.

| Key | Used for | Notes |
| --- | --- | --- |
| `OPENAI_API_KEY` | Brief conversation, recognition, analysis, directions, storyboard, edit planning | Settings → **Test** checks the key and model names without generating anything |
| `HF_API_KEY` + `HF_API_SECRET` | Optional AI video generation (Higgsfield) | **API billing is separate from a Higgsfield website subscription.** Monthly plan credits are, per Higgsfield's docs, not spent by API calls — the API has its own key pair and balance |
| `YOUTUBE_API_KEY` | Optional Discovery metrics and trending chart | Free daily quota from Google Cloud |

Keys are stored only in `data/settings.json` on your computer, sent only to the provider they belong to, and never included in a project export.

## The workflow

Seven workspaces follow the journey. None of them is mandatory, and you can enter from any of them.

1. **Brief** — describe or attach the assignment. The assistant drafts Brief entries; nothing becomes project context until you adopt it. A Brief is optional.
2. **Discover** — describe what you want to make; get popular, relevant short- and long-form videos from YouTube and TikTok, and download the ones you like. Or paste a batch of links.
3. **Library** — your files: upload, organise, and mark which references to analyse and which footage the editing agent may use.
4. **Review** — a browser of your references; open one to play it against its transcript, on-screen text and frame notes, correct mistakes, and analyse it on its own.
5. **Insights** — combine one or more references into a blueprint: a structure with timing, a few techniques, what to avoid. Every point links to the moment it comes from. **Use this blueprint** takes it to Plan.
6. **Plan** — a new Video, optionally in a Series. Compare two directions built on the blueprint, approve one version, build and edit the Storyboard Sheet, export CSV.
7. **Produce** *(optional)* — generate missing clips and let the editing agent assemble a draft from footage you marked for production. Ask for revisions in plain language.

| Discover | Insights blueprint |
| --- | --- |
| ![Discover: short-form results](docs/images/discover.jpg) | ![Insights: blueprint](docs/images/insights.jpg) |

| Storyboard Sheet | Agent-edited draft |
| --- | --- |
| ![Plan: Storyboard Sheet](docs/images/plan-storyboard.jpg) | ![Produce: draft](docs/images/produce.jpg) |

## Your data

Everything lives in `data/` next to the app (change with `VA_DATA_DIR`).

| What | Where | Removed by "Clear cache"? |
| --- | --- | --- |
| Original media, generated clips, rendered drafts | `data/projects/<id>/media/` | No |
| Brief, conversation, corrections, analyses, plans, saved versions | `data/app.db` | No |
| Thumbnails, playback copies, audio chunks, sampled frames | `data/cache/` | Yes — they rebuild |
| API keys and model settings | `data/settings.json` | No — and never exported |

- **Back up everything:** quit the app and copy the `data/` folder.
- **Move one project:** *Export archive* on the project card produces a `.vaproject.tar`; *Import* on another machine restores sources, context, corrections and saved outputs as an independent project.
- **Delete:** items go to Trash first and can be restored. Permanent deletion is always a separate, explicit step that says what will be lost.

## Development

```bash
npm run dev
```

Runs the API (port 4317) and the Vite dev server (port 5173) with reload.

| Script | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript across server, web and tests |
| `npm test` | Behaviour tests for the PRD acceptance scenarios (synthetic provider, real ffmpeg) |
| `npm run test:e2e` | Browser smoke test of the whole journey (needs Playwright, see below) |
| `npm run check:discovery` | **Real searches and downloads** through yt-dlp (and the AI planner if a key is set); reports each platform’s outcome |
| `npm run smoke:provider` | **Calls OpenAI for real** (a few cents): runs intake → recognition → analysis → plan → edit on a clip with known content, or on a video you pass, and prints results with token and time measurements |
| `npm run build` | Production build of the web app |
| `npm run check` | Typecheck + tests + build — what CI runs |
| `npm run package:mac` | Builds the Mac zip for teammates in `release/` |
| `npm run doctor` | Checks Node, ffmpeg, yt-dlp, fonts and configured keys. No network calls |

The browser smoke test uses Playwright as an optional tool:

```bash
npm install --no-save playwright && npx playwright install chromium
```

### Layout

```
server/            Local API (Express + SQLite)
  ai/              Provider layer, output schemas, Demo provider, rule-based edit planner
  routes/          HTTP routes
skills/            Application-time skills: one SKILL.md per AI responsibility
shared/            Types shared by server and web
web/               React app (Vite)
tests/             Behaviour tests and the browser smoke test
docs/              PRD, product proposal, architecture, validation, development notes
```

## Documentation

- [docs/PRD.md](docs/PRD.md) — the product requirements this project answers
- [docs/PRODUCT_PROPOSAL.md](docs/PRODUCT_PROPOSAL.md) — the response the PRD asks for: users, experience, capability assessment, feasibility, cost, staging, open decisions
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how it is built and why
- [docs/VALIDATION.md](docs/VALIDATION.md) — what has been demonstrated, by which kind of test, and what has not
- [docs/PACKAGING.md](docs/PACKAGING.md) — the standard every zip package follows
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — conventions, and how Modern Web Guidance was used
- [skills/README.md](skills/README.md) — the application-time skills

## Known limits

- Narration is not generated: planned dialogue is listed but not voiced in drafts.
- TikTok cannot be searched by keyword or hashtag from outside the app, so Discover reads the recent videos of creators known for the genre. Instagram lists videos only with “Use my browser’s login”; otherwise paste links.
- Frame notes come from sparse samples (up to 16 per video by default). What happens between samples is not observed, and the interface says so.
- Speech timing is to the phrase, not the frame. That is a deliberate requirement, not a defect.
- One person, one computer. There are no accounts and no sync.

## Responsible use

Acquire and analyse only videos you are permitted to use. The owner has confirmed that downloading web videos by URL is allowed for this coursework; that decision does not transfer automatically to other uses. The app does not bypass logins, private videos or regional restrictions. Analysis describes how a video communicates; it cannot show what caused its performance, and it does not verify product claims.

## License

[MIT](LICENSE)
