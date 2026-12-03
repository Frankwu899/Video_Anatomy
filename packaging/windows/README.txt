VIDEO ANATOMY for Windows                                    version __VERSION__
==========================================================================

Understand reference videos, develop your own direction, and build a
shootable storyboard. Everything runs and is stored on your own PC.


START (first time: 3 steps, then about 5 minutes of automatic setup)
--------------------------------------------------------------------

1. Before unzipping: right-click the zip file -> Properties. If there is an
   "Unblock" box at the bottom of the General tab, tick it and press OK.
   (This stops Windows from asking about every file inside.)

2. Right-click the zip -> Extract All. Put the "Video Anatomy" folder
   somewhere you will keep it (Documents is fine - not Downloads).

3. Open the folder and double-click:

        Start Video Anatomy.cmd

   If a blue "Windows protected your PC" box appears, click "More info",
   then "Run anyway". If an "Open File - Security Warning" appears, click
   "Run". This happens because the app is not from the Microsoft Store.

The first start runs the setup by itself (needs internet; the ffmpeg
download is about 200 MB). After that, starting takes a few seconds.

When it is ready, the window shows a green READY line and the app opens in
your browser at  http://localhost:4317  -  if no browser window appears,
copy that address into Chrome, Edge or Firefox.

Keep the black window open while you work. Closing it stops the app.


WHAT IS IN THIS FOLDER
----------------------

  README.txt                  this file
  Start Video Anatomy.cmd     starts the app (runs setup first if needed)
  Setup.cmd                   checks this PC and installs what is missing
  app\                        the software - you never need to open it


WHAT SETUP CHECKS AND INSTALLS
------------------------------

Run Setup.cmd any time. It only installs what is missing, and it needs no
administrator rights. Every download is checked against the checksum its
publisher provides.

  Node.js 22   runs the app            (private copy from nodejs.org)
  ffmpeg       video previews, recognition and draft videos
               (private copy from github.com/BtbN/FFmpeg-Builds;
                if that fails, Windows' own "winget" is tried)
  yt-dlp       Discover and downloading videos from links
               (from github.com/yt-dlp; kept up to date once a day)
  App parts    the libraries the app is built from (from npmjs.com)

Private copies go into  %LOCALAPPDATA%\Video Anatomy\runtime  and are
used only by this app.


FIRST TIME IN THE APP
---------------------

  * Click the gear (Settings) and paste an OpenAI API key, then press Test.
  * No key? Turn on "Demo mode" in Settings to try every screen with
    placeholder results, at no cost.
  * Then: New project -> Discover (find reference videos) or Library
    (upload your own) -> Review -> Insights -> Plan.


WHERE YOUR WORK IS KEPT
-----------------------

  %LOCALAPPDATA%\Video Anatomy\data

(Paste that into the File Explorer address bar to open it.) Projects,
videos, transcripts, storyboards and your API key live there - NOT in this
folder. A newer version of the app finds them automatically. To back up,
copy that "data" folder. API keys are never included in a project export.


IF SOMETHING GOES WRONG
-----------------------

  Setup stopped part-way
      Run Setup.cmd again. Finished steps are skipped.

  "This step uses an AI provider"
      Add an OpenAI key in Settings, or turn on Demo mode.

  The browser did not open
      Look for the green READY line, then go to http://localhost:4317
      yourself. The black window must stay open.

  "Use my browser's login" does not work
      On Windows, Chrome and Edge often do not let other programs read
      their sign-in. Choose Firefox, or download the video yourself and
      upload it in the Library.

  Anything else
      Take a screenshot of the black window and send it to the team.


REMOVING IT
-----------

Delete this folder. To also remove your projects and the private tools,
delete  %LOCALAPPDATA%\Video Anatomy.


Requires Windows 10 (version 1809 or newer) or Windows 11, 64-bit Intel/AMD
or ARM, and an internet connection for setup and for AI features.
