VIDEO ANATOMY for Mac                                        version __VERSION__
==========================================================================

Understand reference videos, develop your own direction, and build a
shootable storyboard. Everything runs and is stored on your own Mac.


START IN TWO STEPS
------------------

1. Unzip, and move the "Video Anatomy" folder somewhere you will keep it
   (Applications or Documents — not Downloads).

2. Open the folder and double-click:

        Start Video Anatomy.command

   The first time, macOS will say it "cannot be opened because it is from an
   unidentified developer". That is expected for software that is not from
   the App Store. Do this once:

        Right-click (or Control-click) the file  →  Open  →  Open

   If there is no "Open" button: Apple menu → System Settings →
   Privacy & Security → scroll down → "Open Anyway".

   The first start also runs the setup (about 2–5 minutes, needs internet).
   After that, starting takes a few seconds.

The app opens in your browser at http://localhost:4317
Keep the Terminal window open while you work. Close it to quit.


WHAT IS IN THIS FOLDER
----------------------

  README.txt                     this file
  Start Video Anatomy.command    starts the app (runs setup first if needed)
  Setup.command                  checks this Mac and installs what is missing
  app/                           the software — you never need to open it


WHAT SETUP CHECKS AND INSTALLS
------------------------------

Run Setup.command any time. It only installs what is missing.

  Node.js 22     runs the app. If your Mac has none, a private copy is
                 downloaded into the app's own folder. No password needed.
  ffmpeg         video previews, recognition, and draft videos.
  yt-dlp         downloading a video from a pasted link.
  App components the libraries the app is built from.

ffmpeg and yt-dlp are installed with Homebrew, the standard Mac installer
for such tools. If Homebrew is not on your Mac, setup installs it first:
it will ask for your Mac password and may install Apple's Command Line
Tools. This is the only step that asks for a password.


FIRST TIME IN THE APP
---------------------

  • Click the gear (Settings) and paste your OpenAI API key, then press Test.
    Each teammate uses their own key, or one you share privately.
  • No key yet? Turn on "Demo mode" in Settings to try everything with
    placeholder results, at no cost.
  • Then: New project → Library → Upload a reference video → Open in Review.


WHERE YOUR WORK IS KEPT
-----------------------

  ~/Library/Application Support/Video Anatomy/data

Projects, videos, transcripts, storyboards and your API key live there —
NOT in this folder. That means:

  • Updating: unzip the new version and use it. Your projects are still there.
    You can delete the old "Video Anatomy" folder.
  • Backup: copy that "data" folder.
  • Sharing one project with a teammate: on the project card choose
    "Export archive", send them the file, and they choose "Import".
    API keys are never included in an archive.

To open that folder: in Finder choose Go → Go to Folder… and paste the path.


IF SOMETHING GOES WRONG
-----------------------

  "…is damaged and can't be opened", or nothing happens on double-click
      Open the Terminal app, type the line below followed by a space, drag
      the "Video Anatomy" folder into the window, and press Return:

          xattr -dr com.apple.quarantine

  Setup stopped part-way
      Run Setup.command again. Finished steps are skipped.

  "This step uses an AI provider"
      Add your OpenAI key in Settings, or turn on Demo mode.

  The browser did not open
      Go to http://localhost:4317 yourself while the Terminal window is open.

  Start completely fresh (this deletes all projects!)
      Delete ~/Library/Application Support/Video Anatomy


REMOVING IT
-----------

Delete this folder. To also remove your projects and the private Node.js
copy, delete ~/Library/Application Support/Video Anatomy.
Homebrew, ffmpeg and yt-dlp are left in place; other apps may use them.


Requires macOS 12 or newer (Apple silicon or Intel) and an internet
connection for setup and for AI features.
