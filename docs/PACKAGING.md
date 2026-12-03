# Packaging standard

Every packaged release of Video Anatomy follows this layout, so a teammate can unzip and use it without instructions from us.

## Build

```bash
npm run package:all
```

Produces `release/Video-Anatomy-<version>-mac.zip` and `release/Video-Anatomy-<version>-windows.zip` (`npm run package:mac` or `npm run package:windows` for one). Bump `version` in `package.json` first; it appears in the file name, in `README.txt` and in `app/VERSION.txt`.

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
- On Windows, do the same from a downloaded zip on a PC that has never run the app (or after deleting `%LOCALAPPDATA%\Video Anatomy`).

## Not yet done

- The package is not signed or notarised by Apple, which is why the first launch goes through Terminal. Signing needs a paid Apple Developer account.
- The Windows package is not signed either, so SmartScreen may show “Windows protected your PC” (More info → Run anyway). Unblocking the zip in its Properties before extracting avoids most prompts.
- There is no Linux package.

## Windows package

Same three-item layout, Windows names:

```
Video Anatomy/
├─ README.txt                   plain text, Windows line endings
├─ Start Video Anatomy.cmd      starts the app; runs setup first if anything is missing
├─ Setup.cmd                    environment check that installs whatever is missing
└─ app/                         the software; app/windows/ holds common.ps1, setup.ps1, start.ps1
```

Rules specific to Windows:

1. **No administrator rights.** Node.js, ffmpeg and yt-dlp are private copies in `%LOCALAPPDATA%\Video Anatomy\runtime`, each checked against its publisher’s SHA-256 list (nodejs.org, github.com/BtbN/FFmpeg-Builds, github.com/yt-dlp). If the ffmpeg download fails, `winget install Gyan.FFmpeg --scope user` is tried.
2. **Windows PowerShell 5.1** (built into Windows 10 and 11) must run the scripts: no PowerShell 7 syntax, and the scripts stay plain ASCII because 5.1 reads BOM-less files in the system code page. The build refuses non-ASCII.
3. The `.cmd` launchers call `powershell.exe -ExecutionPolicy Bypass -File …`, so no system setting has to change. Setup clears the downloaded-file mark (`Unblock-File`) on the package once.
4. User data lives in `%LOCALAPPDATA%\Video Anatomy\data`, the Windows counterpart of Application Support.
5. ARM64 PCs get ARM64 builds of Node.js, ffmpeg and yt-dlp.
