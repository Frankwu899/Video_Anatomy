VIDEO ANATOMY for Mac                                        version __VERSION__
==========================================================================

Understand reference videos, develop your own direction, and build a
shootable storyboard. Everything runs and is stored on your own Mac.


START (first time: 3 steps, about a minute of your attention)
--------------------------------------------------------------

macOS blocks double-clicking programs that come from a downloaded zip and
are not from the App Store. So the FIRST start is done from Terminal. This
works on every macOS version and needs no settings changes.

1. Unzip, and move the "Video Anatomy" folder somewhere you will keep it
   (Documents or Applications — not Downloads).

2. Open the Terminal app (press Command-Space, type "Terminal", press Return).

3. In the Terminal window type the four letters   bash   and then a SPACE.
   Do not press Return yet. Now drag the file

        Start Video Anatomy.command

   from the folder into the Terminal window. A long path appears after
   "bash ". Press Return.

That is all. Setup runs by itself the first time (2–5 minutes, needs
internet), then the app opens in your browser at http://localhost:4317

When it is ready, the Terminal window shows a green READY line and the
address. If no browser window appears (it may open behind Terminal), copy

        http://localhost:4317

into the address bar of Safari or Chrome.

Keep the Terminal window open while you work. Closing it stops the app.


EVERY TIME AFTER THAT
---------------------

Just double-click  Start Video Anatomy.command.
(The first start unlocked the folder, so macOS no longer blocks it.)
If double-clicking is ever blocked again, repeat step 3 above.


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
  yt-dlp         Discover and downloading videos from links. Setup keeps it
                 up to date (at most once a day), because video sites change often.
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

  Double-clicking does nothing, or macOS says it "cannot be opened",
  "is damaged", or "you do not have appropriate access privileges"
      Start it from Terminal as in step 3 above:  type  bash  and a space,
      drag the file into the Terminal window, press Return.

  Setup stopped part-way
      Run Setup.command again. Finished steps are skipped.

  "This step uses an AI provider"
      Add your OpenAI key in Settings, or turn on Demo mode.

  The browser did not open
      Look for the green READY line in the Terminal window, then go to
      http://localhost:4317 yourself. The Terminal window must stay open.

  The page says it cannot connect
      The app is not running. Start it again. If Terminal shows an error,
      send the team this file:
      ~/Library/Application Support/Video Anatomy/last-start.log

  Start completely fresh (this deletes all projects!)
      Delete ~/Library/Application Support/Video Anatomy


REMOVING IT
-----------

Delete this folder. To also remove your projects and the private Node.js
copy, delete ~/Library/Application Support/Video Anatomy.
Homebrew, ffmpeg and yt-dlp are left in place; other apps may use them.


Requires macOS 12 or newer (Apple silicon or Intel) and an internet
connection for setup and for AI features.
