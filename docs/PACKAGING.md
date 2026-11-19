# Packaging standard

Every packaged release of Video Anatomy follows this layout, so a teammate can unzip and use it without instructions from us.

## Build

```bash
npm run package:mac
```

Produces `release/Video-Anatomy-<version>-mac.zip`. Bump `version` in `package.json` first; it appears in the file name, in `README.txt` and in `app/VERSION.txt`.

## What a zip must contain

```
Video Anatomy/
├─ README.txt                     plain text, opens anywhere, written for a non-developer
├─ Start Video Anatomy.command    starts the app; runs setup first if anything is missing
├─ Setup.command                  environment check that installs whatever is missing
└─ app/                           the software (never needs opening)
```

Exactly three things at the top besides `app/`: **a readme, a setup/environment check, and a start command.**

## Rules

1. **Setup checks, then installs.** Each requirement is checked first and installed only if missing. Running Setup twice changes nothing the second time. A failed step says what failed and that Setup can be run again.
2. **Start is self-sufficient.** Double-clicking Start on a fresh Mac must end with the app open: it calls Setup when needed.
3. **User data lives outside the package**, in `~/Library/Application Support/Video Anatomy/`. A new zip finds existing projects and keys automatically, and deleting the unzipped folder loses nothing.
4. **Nothing personal ships.** No `data/`, `.env`, `settings.json`, database or `node_modules`. The build script refuses to package if it finds any.
5. **Least privilege.** Node.js is a private, checksum-verified download that needs no password. Only Homebrew (for ffmpeg and yt-dlp) may ask for one, and the readme says so in advance.
6. **First start never depends on double-click.** macOS blocks unsigned scripts from a downloaded zip (and newer versions removed the right-click → Open bypass), so the readme's first-start instruction is `bash` + drag the file into Terminal. Every script then removes the quarantine flag and restores run permission for the whole folder, so double-click works afterwards.
7. **The readme covers:** the Terminal first start, what is in the folder, what Setup installs, where work is kept, updating, and troubleshooting.
8. **Scripts must run on macOS's bash 3.2.** No bash 4 features, and write `${name}` (with braces) before any non-ASCII character — 3.2 otherwise reads the character as part of the variable name. The build script checks for this.
9. **Optional tools never block.** If yt-dlp cannot be installed, setup still finishes and the app starts.
10. **The web app is prebuilt** (`app/dist`), so the teammate's Mac never compiles anything.

## Sources

| In the zip | Comes from |
| --- | --- |
| `README.txt`, `Setup.command`, `Start Video Anatomy.command`, `app/mac/common.sh` | `packaging/mac/` |
| `app/server`, `app/shared`, `app/skills`, `app/package*.json` | the repository |
| `app/dist` | `npm run build` |

## Before sending a zip

- Unzip it into an empty folder and run Setup, then Start.
- Check `README.txt` shows the right version.
- On a Mac, test once from a **downloaded** copy (not one copied over AirDrop or built locally): only a downloaded zip is quarantined, and that is what teammates get.

## Not yet done

- The package is not signed or notarised by Apple, which is why the first launch goes through Terminal. Signing needs a paid Apple Developer account.
- Windows and Linux packages do not exist yet. When they are added they follow the same three-item layout.
