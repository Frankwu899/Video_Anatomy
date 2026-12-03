# Validation record

The PRD asks that automated tests, synthetic fixtures, real provider tests and observed user acceptance be reported separately, because they establish different things. This page does that.

## Summary

| Kind of evidence | Status | Establishes |
| --- | --- | --- |
| Automated behaviour tests, synthetic provider | **51 passing** (`npm test`) | Workflow rules, persistence, recovery, Trash, export/import, CSV, edit planning, bulk download, ranking, per-video analysis, blueprints |
| Real ffmpeg in those tests | Yes | Probing, audio chunking, frame sampling, draft rendering and revision produce playable files |
| Browser smoke test (`npm run test:e2e`) | **Passing** in headless Chromium | The interface completes Discover → download → review → analysis → blueprint → storyboard → draft with no console errors (yt-dlp replaced by a scripted stand-in) |
| Real OpenAI calls (`npm run smoke:provider`) | **All checks pass** on `gpt-6.1-sol` (2026-11-20), including per-video analysis and blueprints | The OpenAI integration works end to end on two short, clean, synthetic-speech clips. Not a benchmark |
| Real Discover searches (`npm run check:discovery`) | **Run from the cloud build machine** (2026-11-20): YouTube and TikTok return real, relevant, popular videos; Instagram needs a login | See “Real Discover run” below |
| Real downloads (yt-dlp) | **Not verified.** Every attempt from the cloud machine was blocked by that machine’s network, not by the app | Must be run once on a home Mac — see below |
| Real Higgsfield calls | **Not run** | — |
| Real YouTube Data API calls | **Not run** | Optional source; not needed for Discover any more |
| Mac package from a fresh unzip | **Starts** (Linux simulation of the scripts, Node downloaded and verified, components installed, READY) | Not yet confirmed by the owner on macOS |
| Windows package | **Built; scripts not executed.** The PowerShell scripts could not be run in the build environment. Checked: download sources and their SHA-256 lists exist for x64 and ARM64; the ffmpeg zip layout; npm installs the Windows build of the app’s components from the lockfile | Needs one run on a Windows 10/11 PC |
| Observed use by a professional | **Not done** | — |

No claim is made about recognition accuracy on real footage, analysis quality as judged by a professional, generation fidelity, platform coverage, or usability.

## Real OpenAI run — 19 November 2026

First run of `npm run smoke:provider` with the owner's key, using `gpt-5.4-mini` for reasoning and frames and `whisper-1` for speech.

**The fixture.** A 20-second clip built by the script so the right answers are known in advance: six sentences synthesised one at a time with OpenAI text-to-speech and placed at known times — five English, one Mandarin — over three colour cards, each with one burned-in caption. This is clean, single-voice, synthetic speech with no music. It is the easy case.

| Step | Result | Calls | Tokens in / out | Time |
| --- | --- | --- | --- | --- |
| Intake, complete brief | No question asked; 10 Brief entries drafted, including the permitted claim under *Claims* | 1 | 1,275 / 412 | 3.6 s |
| Intake, one vague line | Exactly one question (the objective), with a reason | 1 | 1,195 / 204 | 1.8 s |
| Recognition | Speech and frames complete: 7 speech segments, 6 frame notes, 6 on-screen text items | 2 + 20 s audio | 2,046 / 234 | 4.4 s |
| Analysis, no Brief | 4 insights, 8 citations, all on recognised evidence; audience stated as "not evident from the source beyond…" | 1 | 1,539 / 1,408 | 10.3 s |
| Directions | Two, differing in mechanism ("Promise, problem, proof" vs "Test first, explain after"); both list assumptions | 1 | 1,002 / 471 | 4.5 s |
| Storyboard, 20 s | 5 contiguous shots ending at 20 s; labelled generic; product facts left as bracketed placeholders | 1 | 878 / 677 | 5.2 s |
| Edit plan | 3 uploaded clips placed by name/meaning; 2 shots left as placeholders rather than reusing footage | 1 | 1,157 / 283 | 2.6 s |
| Edit revision ("opening half as long") | Opening 3.0 s → 1.5 s; other shots unchanged | 1 | 1,449 / 283 | 2.0 s |

Measured against the known script:

- **Transcript completeness:** 100% of English words and 100% of Mandarin characters present. The Mandarin sentence inside English speech was transcribed in Chinese.
- **Navigation:** three probed lines were each found in a segment overlapping or within one second of where they were spoken. Segment boundaries came back on whole seconds — phrase-level, as the requirement asks, not frame-level.
- **On-screen text:** all three captions transcribed exactly.

### Same day, on `gpt-6.1-sol` (now the default)

The owner's chosen model for reasoning and frame reading. Same fixture, same 22 checks, all passing on the final run. Roughly 10,400 input and 6,400 output tokens for the whole journey. It is noticeably slower than the small model: analysis took 34 s and the storyboard 32 s, against 10 s and 5 s.

Two runs before that each failed one check, and the reason is worth recording:

1. The test brief used "never leaks" as its key message while only clearing a 24-hour cold claim. The model asked whether the leak claim was supported. That was a real ambiguity in the brief, so the brief was corrected.
2. With a genuinely complete brief, the model still asked a follow-up about how the starter kit works. The PRD wants a draft with no question in that case. The intake skill now defines "sufficient" explicitly (objective, audience, platform or format, key message, call to action) and sends everything else to open items. With that change it produced the draft, qualified the leak wording itself, and listed the open detail without asking.

The lesson for later: a stronger model is more inclined to ask, and skill wording that was enough for one model may need tightening for another. Re-run `npm run smoke:provider` after changing models.

### 20 November — per-video analysis and blueprints, on `gpt-6.1-sol`

A second fixture was added: a different “creator” (problem first — “My water bottle leaked all over my laptop” — then a five-bottle test), 15 seconds, three captions. All checks passed.

| Step | Result | Tokens in / out | Time |
| --- | --- | --- | --- |
| Video analysis (fixture A) | 6 beats, 2 techniques, both on recognised evidence; short-form | 1,171 / 602 | 10.9 s |
| Blueprint, one reference | Single; 5 beats; 3 techniques; 8 citations, all on evidence; stored analysis reused (no extra call) | 1,437 / 1,105 | 17.8 s |
| Blueprint, two creators | Mixed; analysed only B; 4 beats summing to 100%; every beat and technique cites both A and B (14 citations, all on evidence); options kept the real difference — “open with the benefit as in A, or with the problem as in B”, “test one product as in A, or compare several as in B” | 2,808 / 1,900 (2 calls) | 29.2 s |
| Directions from that blueprint | Two different directions; each lists the blueprint beats and techniques it uses | 1,077 / 988 | 24.5 s |

**What this does and does not show.** It shows the request formats, model names, JSON handling, budget enforcement and post-processing work against the real API, and gives first usage numbers: the whole journey for one short reference took about 10,500 input and 4,000 output tokens on a small model plus 20 seconds of transcription. It does **not** show how recognition holds up with music, accents, overlapping voices, fast cuts or long files, and nobody with professional judgement has assessed whether the insights are *good*. One run is also one sample: model output varies.

One thing worth a look in the output: the analysis returned beats that overlap (a "Proof claim" beat 12–18 s and a "Call to action" beat 15–20 s). They are displayed as returned.

## Real Discover run — 20 November 2026

`npm run check:discovery -- "phone unboxing" "funny cat videos"` with yt-dlp 2026.10.26 and `gpt-6.1-sol` planning and judging. Network: the cloud build machine, with YouTube, TikTok and Instagram pages allowed but not their video file servers.

**What came back** (final run, after the fixes listed below):

| Request | Short-form, top results | Long-form, top results | Time |
| --- | --- | --- | --- |
| phone unboxing | Marques Brownlee “ASMR iPhone Duo Unboxing” (2.3M views, relevance 1.00), MKBHD and Unbox Therapy Shorts, Arun Maini TikToks | Unbox Therapy unboxings (1.3–1.5M, relevance 1.00), Trakin Tech unboxings (4.1M) | 51 s |
| funny cat videos | Kareem & Fifi TikToks (0.3–1.8M), Kittisaurus Shorts, a 35M-view cat Short | walter santi “Two Cats and 500 Balls in a Ball Pit” (84M), Kittisaurus challenges | 55 s |

| Source | Result |
| --- | --- |
| YouTube keyword search (yt-dlp, no key) | Works: titles, channels, views, duration, thumbnails |
| YouTube Shorts filter on search | Unreliable: 6 results for “unboxing”, 0 for “smartphone unboxing”, 1 for “funny cat” |
| YouTube hashtag Shorts pages (`/hashtag/<tag>/shorts`) | Work, with very high views — but broad hashtags are loosely related to the request |
| YouTube creator tabs (`/@handle/shorts`, `/@handle/videos`) | Work, with views; no channel name in the entry (filled in from the plan) |
| YouTube per-video details | Blocked on the cloud machine by YouTube’s “confirm you’re not a bot” check |
| TikTok creator pages (`tiktok.com/@handle`) | Work: views, likes, comments, shares, saves, upload date, captions. One suggested account did not exist and was reported as such |
| TikTok hashtag and search pages | Not available (“No working app info”, “Unsupported URL”) |
| Instagram account and hashtag pages | Need a login (“Unable to extract data”). Not tried with a browser login — there is no browser on the cloud machine |
| Headless-browser crawl of TikTok/Instagram search | **Not built.** TikTok search and Instagram hashtag pages need a signed-in session or signed requests; reading them would mean working around protections, which is out of scope. Within the time box, creator-led discovery covered TikTok |

**Fixes made because of this run:** every YouTube video had collapsed into one during de-duplication (the `?v=` id was stripped); channel and playlist entries were removed; Shorts now also come from hashtag pages and creators’ Shorts tabs; the videos sent to the relevance judge are shared fairly across sources (a 163M-view generic hashtag page had crowded out Marques Brownlee’s unboxing Short); judging runs in parallel (90 s → about 50 s per search).

**Downloads — not verified.** All 8 attempts failed for reasons specific to the cloud machine: YouTube asked for a bot check (normal for datacenter addresses), TikTok’s video file servers are outside that machine’s network allowlist, and the Instagram reel needed a login. The failure messages shown were the intended plain-language ones. **Run this once on a home Mac** to verify downloads:

```bash
npm run check:discovery -- "phone unboxing"
```

```bash
DISCOVERY_BROWSER=chrome DISCOVERY_URLS="https://www.instagram.com/reel/<id>/" npm run check:discovery
```

The second form uses your Chrome login for Instagram, and tries any links you list.

## What the automated tests cover

Mapped to the representative scenarios in PRD §12.

| # | Scenario | Test | Result |
| --- | --- | --- | --- |
| 1 | Analyse a reference without a Brief; develop a generic direction | `per-video analysis and the blueprint…` + `planning…` | Pass — the blueprint cites real moments; directions use its beats and techniques; the sheet is labelled generic |
| 2 | Detailed assignment → draft without questions | `bounded grill-me intake` | Pass — zero questions, proposals pending until adopted |
| 3 | Reuse context in an independent project | `projects and reusable context` | Pass — only context fields copied; edits do not cross over |
| 4 | One source fails transcription; the rest stays usable | `recognition and recovery` | Pass — partial coverage, peer unaffected, retry makes one call |
| 5 | An insight opens the correct passage; uncertainty shown | `turns one reference into a blueprint…`, smoke test | Pass — `supported` flag per citation; UI marks uncertain timing |
| 6 | Move/rename keeps historical associations | `keeps blueprint citations working…` | Pass |
| 7 | Folder / planned Video: trash → restore → permanent removal | `library and Trash`, `planning…` | Pass — including name-conflict rename on restore |
| 8 | Approve, edit shots, restart, export matching CSV | `survives a restart…` | Pass — CSV equals the saved version byte for byte across exports |
| 9 | AI production fails or is skipped; storyboard intact | `a failed render keeps…` | Pass |
| 10 | Export and import retain sources, context, corrections, outputs | `portability` | Pass — ids remapped, original untouched, no credentials in archive |
| 11 | Discovery shortlist with transparent basis and missing metrics | `finds real videos…`, `ranks by fit first…`, `gives every search a fair share…` | Pass against a stand-in yt-dlp; **real searches run** (above) |
| 12 | Pasted URL downloads without a search | `downloads many pasted links…` | Pass against a stand-in yt-dlp: parsing, de-duplication, sequence, failure isolation, single retry, thumbnail cache, already-in-library. **Real downloads not verified** (above) |
| 13 | Editing agent assembles, revises pacing, exports playable result | `optional AI production`, `rule-based edit planning` | Pass with the rule-based planner; durations checked with ffprobe |
| 14 | Modern Web Guidance used; bounded grill-me | [DEVELOPMENT.md](DEVELOPMENT.md), `never asks more than two…` | Documented; budget test passes |

Also covered (v0.2): per-video analysis runs only on request and chains after recognition; an analysis is flagged, not discarded, when evidence is corrected, and stays current after export/import; a blueprint reuses stored analyses and analyses only what is missing; single / series / mixed set types; short- and long-form references are never combined; a failed blueprint leaves the previous one current; directions keep only beat and technique names that exist in the blueprint; the browser login flag reaches yt-dlp only when asked; Review list sort and filter.

Also covered: requests from another origin or host are refused; Chinese file names survive upload; a data folder inside a dot-directory is served correctly. Stop leaves no trace and Retry reuses the saved turn; stale-tab overwrite is refused; cache clearing keeps originals and paid results; interrupted jobs are not replayed on startup; edited shots survive regeneration; a file without an audio track is not reported as silent speech.

## What the tests cannot tell you

- Whether `whisper-1` transcribes *your* footage completely — real voices, speech over music, accents, long files. (The real run above covers only clean synthetic speech.)
- Whether sixteen sampled frames are enough to describe a fast-cut video.
- Whether the analysis is insightful, or whether its citations point at the *right* moment rather than merely a real one. The check performed is that evidence exists near the cited time — not that it supports the claim.
- Whether the directions are genuinely different and usable.
- Whether the model follows the skill instructions every time. It did in the single real run above; the Demo provider used by the automated tests is rule-based and always obeys.
- Anything about Higgsfield, YouTube, TikTok or Instagram behaviour.

## Running it on your own footage

The scripted check is one command (a few cents; pass a file to use your own video instead of the fixture):

```bash
npm run smoke:provider -- path/to/reference.mp4
```

By hand in the app, about fifteen minutes. Use a short, permitted video first.

1. **Key and models.** Settings → enter the OpenAI key → **Test**. If a model is reported missing, change it and test again.
2. **Recognition.** Upload a 30–60 second video with clear speech → Review → Recognise. Check: are all phrases present? Do timestamps land on the right sentence? Are captions captured under *On-screen text*?
3. **Analysis.** Mark it *Analyse* → Insights → Analyse. Open each citation: does the moment actually show what the insight says?
4. **Intake.** In a new project paste a complete brief → expect a draft and no question. In another, type one vague line → expect a question, and no more than two in total.
5. **Plan.** New video → Develop two directions → are they different in mechanism? Approve one → Generate storyboard → does the Dialogue column read as a script?
6. **Record the numbers.** Each finished job stores its usage. Read it with:

   ```bash
   sqlite3 data/app.db "select type, status, json_extract(meta_json,'$.usage') from jobs order by created_at desc limit 20"
   ```

   Compare token and audio-minute counts with your provider dashboard to get real cost per reference.

Then, optionally:

7. **Discovery.** Add a YouTube Data API key → Library → Discover.
8. **URL acquisition.** Install yt-dlp → Paste URL with one public link per platform. Note which succeed.
9. **Generation.** Confirm the Higgsfield billing question first (see the proposal, §7). Then Produce → Generate on a single shot.

If a step fails, the message shown is the place to start; the terminal running the app has the technical detail.

## Known gaps to close before relying on it

- Downloads through yt-dlp have only been exercised against a stand-in; see “Real Discover run”.
- TikTok discovery depends on the planner naming real accounts. When it names one that does not exist, the run says so; add accounts you know under “More options”.
- Higgsfield request and response fields are taken from documentation summaries. The response parser looks for `video.url` and falls back to any video link in the reply, but the first real call may still need an adjustment.
- OpenAI calls use JSON mode with server-side validation rather than strict structured outputs. Every reply in the real run parsed, but if a model returns a malformed reply, the user sees a retry prompt and nothing is saved.
- Large files: the upload limit defaults to 2 GB and the request is held in one piece; multi-gigabyte sources have not been tried.
- Interface checks were done at 1440×900 and 820×900 in Chromium only. Safari and Firefox have not been opened.
- No screen-reader pass has been done. Semantics follow the guidance described in DEVELOPMENT.md, but that is not the same as testing with assistive technology.
