# Product proposal

This is the response requested in [PRD §15](PRD.md#15-expected-response-from-the-receiving-ai-agent). It follows the seven items in order.

**A note on sequencing.** The PRD asks for this proposal to be reviewed before implementation begins. The owner's instruction for this session was to build the app, so the proposal and a first implementation are delivered together. The implementation is a working starting point, not a claim that the proposal has been approved: §7 lists the decisions that are still the owner's, and each one can change what is built.

**Update — v0.2 (20 November 2026).** Owner decisions since this proposal: no paid data services; Discover must return real videos, attempted directly; no ad/sponsorship labels; short- and long-form kept apart; per-video analysis lives in Review and runs on request; Insights produces one blueprint (structure → techniques → avoid → “Use this blueprint”). Real runs changed one assessment below: TikTok *is* usable for discovery through creators' pages (keyword and hashtag search are not), and YouTube needs no API key — yt-dlp reads search, hashtag Shorts and creator tabs. Instagram still needs a login. The agreed brief is `docs/prompts/2026-11-20-discover-review-insights.md`; results are in `docs/VALIDATION.md`.

Throughout, three labels are kept apart:

- **Built** — implemented in this repository.
- **Demonstrated** — exercised by a test, with the kind of test stated.
- **Unverified** — written but never run against the real service.

---

## 1. Users, pain points and primary value

**Who.** Brand marketers, agency strategists and planners, producers, and creators who already know marketing and production vocabulary. They arrive with different things in hand: a finished brief, a reference they admire, their own idea, or a recurring product.

**What hurts today.**

- Finding, downloading and organising references happens across separate tools, and the trail of where a reference came from is lost.
- A reference "feels" effective but the mechanism is hard to articulate — and AI summaries are long, generic, and cannot be checked against the footage.
- Advice does not transfer: a technique from someone else's video is not obviously usable for a different brand.
- The same idea gets rewritten several times on its way from direction to script to shot list.
- Tools re-ask the same brand facts, interview at length, and lose paid work when something fails midway.

**Primary value.** *Turn reference videos and project context into an original, usable video plan — where every claim about a reference can be checked against the moment it comes from.*

Two things make that value real, and the design is built around them:

1. **Inspectable understanding.** Analysis is only as useful as it is verifiable. Every insight cites a source moment; one click opens the player there with the transcript line highlighted.
2. **A deliverable that survives.** The Storyboard Sheet and its CSV are the primary outcome. Nothing optional — Discovery, generation, editing — can block or damage them.

---

## 2. End-to-end experience

### The journey

| Step | What the user does | The decision that is theirs |
| --- | --- | --- |
| Start | Create a project — blank, or from another project's brand/product context | Which context still applies |
| Brief *(optional)* | Describe or attach the assignment; review drafted entries | **Adopt** or dismiss each entry |
| Library | Upload, paste a URL, or Discover; organise | **Which sources are evidence** (selected for analysis) |
| Review | Play a source against transcript, on-screen text and frame notes; fix mistakes | Whether recognition is good enough; corrections |
| Insights | Read structure flow and key insights; follow citations | Which technique to borrow |
| Plan | Create a Video; compare two directions | **Approve one version** of a direction |
| Plan | Generate or write the Storyboard Sheet; edit; save a version; export CSV | Duration, format, language; every row |
| Produce *(optional)* | Generate missing clips; assemble a draft; ask for revisions | Whether to spend on generation; which footage is eligible |

### Entry points

Every row of the PRD §5.2 table is supported without detours:

| Starting with | Path in the app |
| --- | --- |
| A clear assignment | Brief → (Library) → Plan |
| References, no brief | Library → Review → Insights → Plan. Directions and storyboards are labelled *generic* and list what they assume |
| An idea, no reference | Plan → *Write my own* direction → approve → storyboard. No reference required |
| A recurring brand | New project → *Start from… context of "X"* → review what was copied |
| Several related videos | Plan → New series → suggest or add topics |
| A document-only deliverable | Stop at *Export CSV* |
| A known URL | Library → *Paste URL* — no search is run |
| A storyboard and footage | Produce → *Assemble draft*. Generation is never triggered |

### Rules that keep the experience short and safe

- **At most two proactive questions** in the Brief conversation, zero when the material is sufficient. The count is enforced in the server, not left to the model. *Ask me more* is an explicit opt-in.
- **Adoption is explicit.** Suggestions are pending until adopted, and dismissed ones are deleted rather than archived. Recommendations are visibly different from statements taken from the user's material. A permitted claim is labelled *Permitted, not verified*.
- **Approval belongs to a version.** Editing an approved direction creates a new, unapproved version; the approval stays where it was given.
- **Saved versions are immutable.** CSV is exported from a saved version, so the file always matches it.
- **Nothing paid repeats silently.** Finished recognition parts are never re-sent; interrupted work waits for an explicit retry; assembling a draft never starts generation.

---

## 3. Information architecture and interaction concepts

### Structure

```
Projects (home)
└─ Project
   ├─ Brief       conversation  ·  Brief review (to review / this assignment / reusable context)
   ├─ Library     folder tree  ·  file list or grid  ·  details  ·  Discover  ·  Paste URL  ·  Trash
   ├─ Review      player + evidence timeline  ·  evidence list (search, filter, correct)
   ├─ Insights    selected sources  ·  structure flow  ·  key insights  ·  comparison  ·  limits
   ├─ Plan        videos and series  ·  1 Direction  ·  2 Storyboard Sheet
   └─ Produce     plan & material  ·  agent-edited drafts          (optional)
```

Six workspaces map to the six things a user actually does. The PRD's concepts (Resource, Reference, Analysis, Series, Video, Direction, Production brief, Storyboard Sheet, Draft) each appear under their own name, but several share a workspace: a Direction and its Storyboard live together under one Video because they are steps of the same decision.

### Key interaction concepts

1. **Evidence timeline with one playhead.** Speech is drawn as bars (intervals). On-screen text and visual notes are drawn as dots and diamonds (single sampled frames). The shapes differ on purpose: the interface never implies that the time between two samples was observed. Unrecognised ranges are hatched, with the reason on hover. When an analysis exists, its structure beats appear as a fourth row.
2. **Citations are doors.** An insight's example ends in a chip — *hero-reference.mp4 · 0:12*. It opens Review at that moment with the supporting line marked. If the line has since been corrected, Review shows the wording the analysis relied on. If the source was permanently deleted, the chip says so and is inert; it is never silently re-pointed.
3. **Analyse and Produce are flags, not folders.** Two toggles per file — *Analyse* (creative evidence) and *Produce* (eligible footage) — are independent of where the file is stored. A reference is never footage unless the user says so.
4. **Structure flow as an ordered list.** Beats render as connected cards and are, in the markup, an ordered list of buttons: the visual flow and the accessible alternative are the same element.
5. **A sheet that is also a script.** One row per shot. Reading the Dialogue column top to bottom is the script; there is no second representation to drift. Rows the user edits are marked and survive regeneration.
6. **Stop where Send was.** While a reply is being generated, the Send button becomes Stop in the same position. A stopped attempt changes nothing; *Try again* reuses the saved message.
7. **Consequences before deletion.** Every delete dialog states what moves to Trash and what stays; permanent deletion states what is erased, including recognition results that would cost money to recreate.

### Visual direction

Light blue/lavender Glassmorphism, with a rule that keeps it usable: **translucency is reserved for chrome** (navigation rail, top bar, dialog backdrops), while working surfaces — tables, transcripts, the sheet — are near-opaque so dense text keeps its contrast. Violet is the single accent, used for the primary action and the current selection. The interface falls back to solid surfaces when the browser lacks `backdrop-filter` or the user asks for reduced transparency or more contrast.

---

## 4. Capability, agent, skill and tool assessment

### The organising principle

**One skill = one responsibility = one validated model call.** There is no orchestrating agent and no agent per page. A skill is a Markdown file (`skills/<name>/SKILL.md`) that states the professional process and the output contract; the server loads it, sends one JSON input, and validates the JSON that comes back. Everything predictable — files, folders, Trash, saving, export, rendering — is ordinary code with no model involved.

This is the smallest structure that satisfies the PRD, and it is easy to evaluate: each skill can be improved and tested in isolation.

### Assessment by capability

| Capability | Form | Inputs → outputs | Tools / services | Human checkpoint | When unavailable | Complexity justified because |
| --- | --- | --- | --- | --- | --- | --- |
| **Assignment intake (grill-me)** | Skill, 1 call per turn | Message, attachment text, adopted Brief, question budget → reply, at most one question, proposals, open items | OpenAI text model | Adopt / dismiss each proposal | Brief can be typed by hand | Clarification needs judgement about which decision matters most |
| Document reading | Tool | .docx / .pdf / .xlsx / .txt → text | mammoth, unpdf, read-excel-file (local) | — | File is stored and marked *not read*; paste text instead | Deterministic extraction |
| **Autonomous search + popularity** | Skill (queries, relevance) + tool (metrics) | Task → queries; candidates → relevance; API metrics → popularity rank | YouTube Data API v3 | User chooses what to acquire | Labelled search links for every platform | Query writing and relevance need judgement; ranking must be transparent arithmetic |
| **Paste-URL download** | Tool | URL → local file + source metadata | yt-dlp on the user's machine | User pastes the URL | Explains why; offers link-only record or manual upload | No reasoning involved |
| Speech transcription | Tool (model API) | Audio chunk → timed segments | ffmpeg; OpenAI `whisper-1` | Corrections in Review | Partial results kept; retry only what is missing | — |
| Frame reading | Skill, 1 call per 8 frames | Sampled frames → visual note + on-screen text | ffmpeg; OpenAI vision model | Corrections in Review | Speech-only evidence still usable | Description needs a vision model |
| **Structure & method analysis** | Skill, 1 call | Evidence lines with timestamps (+ Brief) → beats, insights, citations, limits | OpenAI text model | User verifies via citations | Previous analysis stays current | The core interpretive step |
| Topic ideation | Skill, 1 call | Context, insights, existing titles → topic previews | OpenAI text model | Pick which to add | Add videos by hand | Small, optional |
| **Direction development** | Skill, 1 call (generate or refine) | Video, context, insights, steer → two directions | OpenAI text model | **Approve a version** | Write your own direction | Divergent options need judgement |
| **Production planning** | Skill, 1 call + normalisation | Approved direction, context, duration, locked rows → brief + shots | OpenAI text model | Edit every cell; save versions | Start a blank sheet | Shot writing needs craft; timing and numbering are fixed in code |
| CSV export | Ordinary code | Saved version → file | — | — | Always available | — |
| **Video generation** | Tool (external API) | Prompt + aspect → clip | Higgsfield text-to-video | **Confirm before spending**, per shot | Assemble from own footage | — |
| **Autonomous editing agent** | Skill (plan / revise) + validator + renderer | Saved shots + eligible assets (+ instruction) → edit decision list → MP4 | OpenAI text model; ffmpeg locally | Review, revise, download | Built-in rules plan the edit with no AI at all | Selection and revision need judgement; cutting must be exact and reproducible |
| Coordination & recovery | Ordinary code | Jobs table; per-chunk task state | SQLite | Stop / retry | — | Must be predictable |

### The specific items the PRD names

**Overview grill-me.** Adapted from the open-source "grill-me" interviewing skill, whose original form walks every branch of a decision tree until nothing is unresolved. The adaptation keeps the *thinking* (enumerate decisions, find prerequisites, resolve what the material already answers, recommend) and bounds the *asking*: one question per turn, the most consequential one, with a recommended answer, while a budget of two remains. Everything else becomes a labelled open item on the draft. The budget is enforced in code: when it is spent, the server discards any question the model returns unless the user pressed *Ask me more*. Proposals are validated one at a time, so one malformed proposal cannot discard a useful reply. Research for brand facts is deliberately excluded — the skill uses supplied material only and never asserts a product fact as its own recommendation.

**Autonomous search and popular/trending filtering.** Honest assessment per platform:

| | Discovery | Popularity basis | Verdict |
| --- | --- | --- | --- |
| **YouTube** | Official Data API: keyword search, and the platform's own *most popular* chart by region and category | Public views, likes, comments; upload date. Shares are not public | **Feasible now** with a free API key (default quota 10,000 units/day; one search costs 100) |
| **TikTok** | Research API is restricted to approved academic applicants; Commercial Content API covers ads only | None available without approval | **Not feasible** for autonomous discovery in the Demo. Search links only |
| **Instagram** | Graph API needs a Business account and app review; hashtag search is narrow and rate-limited | None public | **Not feasible** in the Demo. Search links only |

Platform access rules change. The table reflects each platform's public documentation as understood at the time of writing; it was not re-checked from the build environment, which could not reach those sites. Confirm quota and eligibility in your own developer consoles.

The proposed method combines both approaches the PRD allows: the platform's own trending chart where a category fits, plus a product-owned score. *Relevance* is judged by the model from title and description **without being shown view counts**. *Popularity* is a percentile rank inside the retrieved set, from views per day since upload and public engagement per view. Relevance gates the list — a video judged irrelevant is dropped however many views it has. The result states its scope (platform, region, upload window, retrieval time), lists missing metrics per video, and never compares raw counts across platforms. Third-party scrapers could add TikTok and Instagram metrics but cost money and raise terms-of-service questions; that is an owner decision (§7).

**Pasted-URL downloading.** yt-dlp, run locally, handles public videos on all three platforms. It is a moving target: platforms change, and logged-in-only, private or region-blocked videos fail. The app reports the specific reason and offers a link-only record or manual upload; it never passes cookies or works around restrictions. Whether acquisition is acceptable under each platform's terms for this coursework is an owner judgement.

**AI video generation.** The owner has a Higgsfield account. Two findings from Higgsfield's developer documentation shape the proposal:

1. **The API is billed separately from the website subscription.** API requests use an API key pair and draw on an API balance; monthly plan credits are spent in the web app. The 3,000 monthly credits therefore may not fund API generation. This needs confirming in the owner's account before any plan depends on it.
2. The API is asynchronous: submit to a model path, poll a status URL, download `video.url`. Text-to-video needs only a prompt, which suits a local app with no public URL for image inputs.

The integration targets text-to-video with a configurable model path (default `alibaba/wan-3.0-prime/text-to-video`), generates **one shot at a time on explicit confirmation**, and labels and files the result against the shot and storyboard version. It has **not been run**.

If the API balance is a blocker, the fallback that keeps the Demo intact is: generate clips in the Higgsfield web app with plan credits, download them, and drop them into *Production Assets*. The editing agent treats them like any other footage.

**Autonomous editing agent.** Three stages with a clear boundary:

1. *Plan* (reasoning) — the skill maps eligible assets to shots, chooses trims, and writes notes about what it could not do.
2. *Validate* (code) — every asset id must exist and be eligible; trims are clamped to real durations; on-screen text is copied from the saved storyboard, so the agent cannot introduce copy or claims.
3. *Render* (code) — ffmpeg normalises each clip to the target aspect, burns in on-screen text, concatenates, and mixes a music bed if an audio asset is eligible.

Missing footage becomes a labelled placeholder slate, never a reused or invented clip. Revisions ("shorter opening", "faster pacing", "different shot for S03") produce a new draft from the same assets. All rendering is local and free; only the planning call costs anything, and with no AI provider configured, built-in rules plan the edit instead. **Not included:** narration (text-to-speech) and transitions — both are noted in the draft rather than faked.

**Development-time Modern Web Guidance.** A separate matter from the app's own skills. It was installed and read in the development environment; see [DEVELOPMENT.md](DEVELOPMENT.md#modern-web-guidance) for what was consulted, what was applied, and the one limitation encountered.

### Model choices and cost

No single model is required. Model names are settings, and *Settings → Test* verifies them against the key.

| Responsibility | Default | Why | Alternative to benchmark |
| --- | --- | --- | --- |
| Transcription | `whisper-1` | Returns segment timestamps, which the timeline needs | `gpt-4o-transcribe` — likely more accurate, but text-only; the app then labels timing as *approximate* |
| Frame reading | `gpt-6.1-sol` at low image detail | Same model as reasoning, one setting to manage | A smaller vision model if per-frame cost matters |
| Reasoning skills | `gpt-6.1-sol` | The owner's chosen model | A smaller model such as `gpt-5.4-mini` for the cheap steps (intake, edit planning) |
| Video generation | Higgsfield text-to-video | The owner's existing account | — |

**Cost drivers, in the order they matter:**

1. *Video generation* — per clip, priced by model and duration. By far the largest; hence one shot at a time, confirmed.
2. *Transcription* — per audio minute.
3. *Frame reading* — per image; capped at 16 frames per source by default.
4. *Reasoning* — a handful of text calls per project; the evidence for a long video is the biggest input.

No dollar figures are given here. Every job records its provider, model, call count, tokens, audio seconds and wall time, and the first real run produced actual quantities: about 10,500 input and 4,000 output tokens on `gpt-5.4-mini` plus 20 seconds of transcription for one short reference taken from intake to a revised edit plan — see [VALIDATION.md](VALIDATION.md#real-openai-run--19-november-2026). Multiply by your provider's current prices; longer references scale mainly with audio minutes and transcript length.

---

## 5. Local running and a later URL path

### Local (built)

A small Node server on the user's computer serves the web app and does the work. It binds to `127.0.0.1` only.

| Concern | Choice | Why |
| --- | --- | --- |
| Execution | Node 22, Express | One runtime for API, ffmpeg orchestration and provider calls; no separate services |
| Durable records | One SQLite file (Node's built-in driver) | No native build step; transactional; trivially backed up |
| Media | Files on disk under `data/projects/<id>/media/`, named by id | Rename and move never touch the file, so links cannot break |
| Cache | A separate `data/cache/` tree | Clearing it can never touch originals or paid results |
| Credentials | `data/settings.json` or `.env` | Kept apart from project data and from exports |
| Portability | `.vaproject.tar` — manifest, project JSON, media | Every id is remapped on import, so copies are independent |

What needs the internet: every AI step, Discovery, and URL acquisition. What works offline: the library, playback, Review of already-recognised sources, editing and exporting the storyboard, Trash, export/import, and rendering drafts with the rule-based planner.

### URL-accessible version (evaluated, not built)

A public URL does not by itself mean hosted storage or accounts. Three options, cheapest first:

| Option | What it is | Works | Does not | Running cost |
| --- | --- | --- | --- | --- |
| **A. Tunnel to the local app** | The owner runs the app and shares it through a tunnel (Cloudflare Tunnel, Tailscale Funnel, ngrok) | Everything, immediately; data never leaves the owner's computer | Only while that computer is on; the app has no login today, so the tunnel must add one | None for the tunnel tiers suitable for a demo |
| **B. Static front end + browser storage** | The web app on a static host; data in the browser (IndexedDB/OPFS); the user's own API key | Brief, planning, storyboard, CSV | ffmpeg in the browser is slow and memory-bound for real video; yt-dlp cannot run; storage is per-browser, can be evicted, and does not follow the user to another device or origin; keys sit in the browser | None |
| **C. Hosted backend** | The current server in a container with a disk | Everything, for several users | Needs accounts, per-user isolation, upload limits, and storage that grows with every video | A continuously running paid server — which the PRD says not to assume |

**Recommendation: A for the course Demo**, with access control added first (the tunnel's own, or a simple passcode). It is the only option that delivers the whole product at a URL with no new infrastructure and no data migration. B is a credible "light" mode later for planning-only use. C is the real product path if this continues beyond the course, and the existing export archive is the bridge: a project exported locally imports into a hosted instance unchanged.

What changes when the origin or device changes: with A, nothing — the data stays where it is. With B, a new origin or browser starts empty, and the export/import archive is the only way to move work. No cross-device synchronisation is promised under any option.

---

## 6. Staged implementation and validation plan

| Stage | Scope | State in this repository | What validation remains |
| --- | --- | --- | --- |
| **1. Local core** | Projects, context reuse, Brief, Library, Trash, recognition, Review, Insights, Plan, Storyboard, CSV, export/import | Built. Behaviour tests and a browser smoke test pass against the synthetic provider; one real OpenAI run passed on a short clip with known content | **Real footage**: transcript completeness on permitted videos in English and Chinese with music and natural voices; analysis usefulness judged by a professional; cost per reference at realistic lengths |
| **2. Discovery** | YouTube search + chart + metrics; search links for TikTok/Instagram; paste-URL for all three | Built. Ranking tested against a fake API | Run with a real YouTube key; try yt-dlp on five public URLs per platform and record success, failure reason and time |
| **3. AI production** | Editing agent with revisions; Higgsfield generation | Editing built and render-tested. Generation built, never called | One generated clip end to end, after the billing question is settled; one draft from real footage reviewed for whether the edit is sensible |
| **4. URL access** | Tunnel + access control | Not built | Decide the option; add a passcode; test from a second device |

**Smallest useful demonstration of the extensions** — achievable in one sitting once keys are in place:

1. Discover: one YouTube query with a key → shortlist with stated basis → acquire one result.
2. Paste one public TikTok URL → local file with source metadata.
3. Generate one four-second clip for one shot (one paid call).
4. Assemble a draft from that clip plus two uploaded clips → revise pacing → download the MP4.

**Recognition benchmark** (PRD M5). Six to ten permitted files chosen to differ: clear single-speaker English; Mandarin; mixed English/Chinese; speech over music; fast cuts with heavy on-screen text; no speech at all; one long file. For each, record: did it complete; what share of the audible speech is present; are on-screen captions captured; can a named line be found and reached in under ten seconds. Compare `whisper-1` with a text-only transcription model on the same files, reporting completeness and navigation usefulness **separately from** timestamp precision.

Numerical budgets and thresholds should be set after these first measurements, not before.

---

## 7. Decisions still needed from the owner

Only the ones that change what gets built:

1. **Higgsfield billing.** Does the account have API access and an API balance, or only website plan credits? If only the latter: fund an API balance, or adopt the "generate on the website, upload the clips" path?
2. **Spending limit.** What total may be spent on provider calls for development and the Demo? This sets how much real footage can be benchmarked and whether larger models are tried for analysis.
3. **Platform scope for Discovery.** Is YouTube-only verified discovery, with labelled search links for TikTok and Instagram, acceptable for the Demo — or should a paid third-party data source be evaluated for those two?
4. ~~Acquisition policy.~~ **Decided:** downloading web videos by URL is allowed for this coursework, from any site yt-dlp supports.
5. **URL delivery.** Is a tunnel to the owner's own machine (option A) enough for the Demo, and who needs access?
6. **Narration.** Should drafts include generated voice-over (one more paid capability), or is silent/production-audio assembly enough for discussing pacing?
7. **Languages.** Which languages must the recognition benchmark cover beyond English and Mandarin?
8. **Licence.** The repository ships with an MIT licence as a conventional default. Change or remove it if the course or the owner prefers otherwise.
