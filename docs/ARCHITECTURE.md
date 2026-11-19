# Architecture

How Video Anatomy is built, and why each choice was made. For the product reasoning see [PRODUCT_PROPOSAL.md](PRODUCT_PROPOSAL.md).

## Shape

```
Browser (React)  ──HTTP──▶  Local server (Node, 127.0.0.1)
                              ├─ SQLite            data/app.db          durable records
                              ├─ Files             data/projects/…      originals, clips, drafts
                              ├─ Cache             data/cache/…         rebuildable
                              ├─ ffmpeg / ffprobe  probe, thumbnails, audio chunks, frames, render
                              ├─ yt-dlp            URL acquisition (optional)
                              └─ Providers         OpenAI · Higgsfield · YouTube Data API
```

One process, one data folder, no accounts. The server is the only thing that talks to providers, so API keys never reach the browser.

## Principles

1. **Reasoning and predictability are separated.** A model is called only where judgement is needed. Files, folders, Trash, saving, export and rendering are plain code and behave the same every time.
2. **One skill, one call, one validated result.** No agent loop decides what to do next; the user does. This keeps cost visible and failures local.
3. **Durable by default.** Anything that cost money or human effort is stored in the database or the project folder — never in cache, never only in memory.
4. **Nothing replays itself.** After a crash or restart, unfinished work is marked *interrupted* and waits.
5. **Say what was not done.** Coverage states, missing metrics, placeholders and assumptions are data in the model, not afterthoughts in the UI.

## Data model

All ids are prefixed random strings (`res_…`, `vid_…`). That makes them recognisable in JSON and lets import and duplication remap every id with one pass.

| Table | Concept | Notes |
| --- | --- | --- |
| `projects` | Project | Holds the adopted Brief (`brief_json`) and where the project came from |
| `messages`, `proposals` | Brief conversation | Proposals are *pending only*; adopting or dismissing deletes the row |
| `folders`, `resources` | Library | A resource's file is named by its id, so rename and move change one column and cannot break a link. `selected` and `production_use` are independent flags |
| `rec_tasks`, `evidence` | Recognition | One task per audio chunk or frame batch. Evidence rows keep `original_text` once corrected |
| `analyses` | Analysis | One row per run. The *current* analysis is the newest successful row, so a failed run cannot displace a good one |
| `series`, `videos` | Plan | A video holds the working storyboard (`storyboard_json`) |
| `directions` | Direction | Versions share a `lineage_id`. Approval is a timestamp on one row |
| `storyboard_versions` | Saved Storyboard Sheet | Immutable snapshots; CSV is rendered from these |
| `generations`, `drafts` | AI production | Each row names the storyboard version it was made from |
| `discovery_runs`, `candidates` | Discovery | A run stores its method, scope and limits alongside the results |
| `jobs` | Long-running work | Progress, status, and measured usage (calls, tokens, audio seconds, wall time) |

Trash is a `trashed_at` timestamp plus a `trash_batch`, so a folder and its contents — or a series and its videos — restore together.

## Storage promise

| Category | Location | Survives cache clear | In a project export |
| --- | --- | --- | --- |
| Originals, generated clips, rendered drafts | `data/projects/<id>/media/` | Yes | Yes |
| Context, conversation, corrections, plans, analyses | `data/app.db` | Yes | Yes |
| Completed recognition (paid) | `data/app.db` | Yes | Yes |
| Thumbnails, playback copies, audio chunks, frames | `data/cache/<id>/` | No — rebuilt on demand | No |
| API keys, model names | `data/settings.json` | Yes | **Never** |

## Request flow for an AI step

```
route ──▶ startJob(...)            row in `jobs`, AbortController kept in memory
            └─ callSkill(name, input)
                 ├─ load skills/<name>/SKILL.md      system instruction
                 ├─ provider: OpenAI | Demo          one request, JSON output
                 └─ zod schema                        lenient on types, strict on shape
            └─ post-process in code                  clamp times, verify ids, enforce budgets
            └─ write result                          only if the job was not stopped
browser polls /projects/:id/jobs  ──▶  pages reload when a job starts or settles
```

Things enforced in code rather than trusted to the model:

- the intake question budget;
- that proposals name a real Brief field and differ from what is already adopted;
- that citations refer to a selected source and fall inside its duration, and whether evidence exists at that moment;
- that shots are contiguous, ordered and numbered;
- that user-edited shots return verbatim after regeneration;
- that an edit plan references only eligible assets, trims inside real durations, and uses on-screen text from the saved storyboard.

## Recognition pipeline

```
resource ─▶ plan tasks ─┬─ speech:  N audio chunks  ─▶ ffmpeg (mono 16 kHz) ─▶ transcription ─▶ evidence (intervals)
                        └─ visual:  ≤16 frames in batches of 8 ─▶ ffmpeg stills ─▶ vision skill ─▶ evidence (point samples)
```

- A failed task is recorded with its reason; the others continue. The job ends *partial*.
- Retry runs only tasks that are not done. Evidence from finished tasks — including corrections — is never touched.
- Coverage is derived from task states and is specific: *no audio track* (from the file), *no speech returned* (the transcriber was empty; loudness is reported as supporting context, not proof), *partial*, *complete*.
- Timing is labelled: `provider` (segment timestamps), `approximate` (text-only model; sentences spread across the chunk), `sampled` (a single frame).

## Editing agent

```
saved storyboard version + eligible assets (+ instruction)
        │
        ▼   plan      skill `editing-agent`, or built-in rules when no provider is configured
edit decision list    { clips: [{ shotId, assetId|null, inS, outS, text }], musicAssetId }
        │
        ▼   validate  code — ids, eligibility, trim bounds, text from the plan
        ▼   render    ffmpeg — per-clip normalise → concat → optional music bed
MP4 in Production Assets / Drafts, tied to the storyboard version
```

A revision is the same pipeline with the previous decision list and an instruction as extra input, producing a new draft row that points to its parent.

## Web app

React with Vite; plain CSS with custom properties; no component library. State is server state fetched per page plus a small project context that polls jobs and bumps a counter pages listen to. Platform features are used directly: `<dialog>` for modals, the Popover API for menus, container queries for the storyboard table, `content-visibility` for long evidence lists.

## Security posture

- The server binds to `127.0.0.1` and rejects API requests whose `Host` or `Origin` is not local, which also blocks DNS-rebinding from other websites. Extra hostnames (for a tunnel) are opt-in through `VA_ALLOWED_HOSTS`.
- Keys are written with owner-only permissions and are masked in error messages.
- Imports extract only the three expected archive entries and never follow links.
- There is no authentication. Do not expose the port to a network without adding access control first (see the URL options in the proposal).
