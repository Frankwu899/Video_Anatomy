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

## State (v0.2.0)

- Seven workspaces: Brief, **Discover**, Library, Review, Insights, Plan, Produce.
- **Discover** returns real popular videos (YouTube search, hashtag Shorts, creator tabs; TikTok creators), short- and long-form apart, and downloads them in bulk. Real searches verified from the cloud machine; **downloads not yet verified** (that machine's network blocked video file servers).
- **Review** is a file browser; each video has its own analysis, run on request.
- **Insights** turns one or more references into one blueprint (single / series / mixed) that Plan builds directions on.
- 51 automated tests and the browser smoke test pass. Real `gpt-6.1-sol` run passes all checks, including blueprints.
- Packages: `npm run package:all` → Mac and Windows zips in `release/`. Standard in `docs/PACKAGING.md`. The Windows scripts have not yet been run on a Windows PC.

## Decisions already made by the owner

- Keep the MIT licence.
- Model: `gpt-6.1-sol`.
- Downloading web videos by URL is allowed, from any site.
- No paid search or scraping services; TikTok/Instagram discovery attempted directly, with pasted links as the fallback.
- No ad/sponsorship labels. Short- and long-form are kept apart.
- Per-video analysis lives in Review and runs only on request; Insights produces one blueprint (structure → techniques → avoid → Use this blueprint).
- Higgsfield: only plan credits are confirmed; API access is unknown. Generation testing is deferred.
- Every zip for teammates must contain a readme, a setup/environment check that installs what is missing, and the software.

## Next piece of work

The agreed coding prompt for v0.2.0 (Discover, Review, Insights rework) is `docs/prompts/2026-11-20-discover-review-insights.md`.

## Open items, most useful first

1. **Verify real downloads on a Mac:** `npm run check:discovery -- "phone unboxing"`, then with `DISCOVERY_BROWSER=chrome` for Instagram. Record results in `docs/VALIDATION.md`.
2. **Run the Windows zip once on a Windows 10/11 PC** (the scripts were written for Windows PowerShell 5.1 but could not be executed in the build environment).
3. **Confirm the 0.2.0 Mac zip starts** (first start from Terminal with `bash` + drag; see the package README). 0.1.3 fixed the bash 3.2 crash; not yet confirmed by the owner.
4. Run recognition, video analysis and blueprints on real, permitted footage (English and Chinese, with music) and have a professional judge the blueprints.
5. Higgsfield generation once API access is settled (fallback: generate on the website, upload clips into Production Assets).
6. On GitHub, set `main` as the default branch.
7. Not built: narration (text-to-speech) in drafts; Apple and Microsoft code signing; headless-browser crawling of TikTok/Instagram search (would require working around their protections).

## Things that are easy to get wrong

- The OpenAI key used for the cloud test is stored in a cloud environment, not in the repo. On a Mac, enter a key in the app's Settings (or `.env`).
- App data on a packaged Mac install lives in `~/Library/Application Support/Video Anatomy/`, not in the unzipped folder. A developer checkout uses `./data`.
- After changing the model or any `skills/*/SKILL.md`, run `npm run smoke:provider` (real, paid calls). A stronger model changed intake behaviour once already.
