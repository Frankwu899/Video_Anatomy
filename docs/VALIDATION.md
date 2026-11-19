# Validation record

The PRD asks that automated tests, synthetic fixtures, real provider tests and observed user acceptance be reported separately, because they establish different things. This page does that.

## Summary

| Kind of evidence | Status | Establishes |
| --- | --- | --- |
| Automated behaviour tests, synthetic provider | **40 passing** (`npm test`) | Workflow rules, persistence, recovery, Trash, export/import, CSV, edit planning |
| Real ffmpeg in those tests | Yes | Probing, audio chunking, frame sampling, draft rendering and revision produce playable files |
| Browser smoke test (`npm run test:e2e`) | **Passing** in headless Chromium | The interface completes the reference → storyboard → draft journey with no console errors |
| Real OpenAI calls | **Not run** | — |
| Real Higgsfield calls | **Not run** | — |
| Real YouTube Data API calls | **Not run** | — |
| Real yt-dlp acquisition | **Not run** | — |
| Observed use by a professional | **Not done** | — |

**Why the real-provider rows are empty.** The environment this was built in blocks outbound connections to `api.openai.com`, `api.higgsfield.ai`, `googleapis.com`, `youtube.com`, `tiktok.com` and `instagram.com`, and no credentials were present. Those integrations are written from the providers' documentation and have never executed. Treat them as unverified until the checklist below has been run.

No claim is made about recognition accuracy, analysis quality, generation fidelity, platform coverage, cost, speed, or usability.

## What the automated tests cover

Mapped to the representative scenarios in PRD §12.

| # | Scenario | Test | Result |
| --- | --- | --- | --- |
| 1 | Analyse a reference without a Brief; develop a generic direction | `analysis…` + `planning…` | Pass — insights cite real moments; direction and sheet are labelled generic |
| 2 | Detailed assignment → draft without questions | `bounded grill-me intake` | Pass — zero questions, proposals pending until adopted |
| 3 | Reuse context in an independent project | `projects and reusable context` | Pass — only context fields copied; edits do not cross over |
| 4 | One source fails transcription; the rest stays usable | `recognition and recovery` | Pass — partial coverage, peer unaffected, retry makes one call |
| 5 | An insight opens the correct passage; uncertainty shown | `analysis…`, smoke test | Pass — `supported` flag per citation; UI marks uncertain timing |
| 6 | Move/rename keeps historical associations | `keeps citations working…` | Pass |
| 7 | Folder / planned Video: trash → restore → permanent removal | `library and Trash`, `planning…` | Pass — including name-conflict rename on restore |
| 8 | Approve, edit shots, restart, export matching CSV | `survives a restart…` | Pass — CSV equals the saved version byte for byte across exports |
| 9 | AI production fails or is skipped; storyboard intact | `a failed render keeps…` | Pass |
| 10 | Export and import retain sources, context, corrections, outputs | `portability` | Pass — ids remapped, original untouched, no credentials in archive |
| 11 | Discovery shortlist with transparent basis and missing metrics | `discovery…` | Pass against a **fake** YouTube API |
| 12 | Pasted URL downloads without a search | — | **Not demonstrated.** Only the refusal paths are tested (unsupported host, missing yt-dlp, link-only record) |
| 13 | Editing agent assembles, revises pacing, exports playable result | `optional AI production`, `rule-based edit planning` | Pass with the rule-based planner; durations checked with ffprobe |
| 14 | Modern Web Guidance used; bounded grill-me | [DEVELOPMENT.md](DEVELOPMENT.md), `never asks more than two…` | Documented; budget test passes |

Also covered: requests from another origin or host are refused; Chinese file names survive upload; a data folder inside a dot-directory is served correctly. Stop leaves no trace and Retry reuses the saved turn; stale-tab overwrite is refused; cache clearing keeps originals and paid results; interrupted jobs are not replayed on startup; edited shots survive regeneration; a file without an audio track is not reported as silent speech.

## What the tests cannot tell you

- Whether `whisper-1` transcribes your footage completely, especially Mandarin, mixed-language speech, or speech over music.
- Whether sixteen sampled frames are enough to describe a fast-cut video.
- Whether the analysis is insightful, or whether its citations point at the *right* moment rather than merely a real one. The check performed is that evidence exists near the cited time — not that it supports the claim.
- Whether the directions are genuinely different and usable.
- Whether the model follows the skill instructions as written. The Demo provider is rule-based and always obeys.
- Anything about Higgsfield, YouTube, TikTok or Instagram behaviour.

## First real-provider run

About fifteen minutes. Do it on a short, permitted video first.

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

- Higgsfield request and response fields are taken from documentation summaries. The response parser looks for `video.url` and falls back to any video link in the reply, but the first real call may still need an adjustment.
- OpenAI calls use JSON mode with server-side validation rather than strict structured outputs. If a model returns a malformed reply, the user sees a retry prompt and nothing is saved.
- Large files: the upload limit defaults to 2 GB and the request is held in one piece; multi-gigabyte sources have not been tried.
- Interface checks were done at 1440×900 and 820×900 in Chromium only. Safari and Firefox have not been opened.
- No screen-reader pass has been done. Semantics follow the guidance described in DEVELOPMENT.md, but that is not the same as testing with assistive technology.
