# Video Anatomy - start the app and open it in your browser.
. (Join-Path $PSScriptRoot 'common.ps1')
$Url = "http://localhost:$Port"

function Open-Browser {
  if ($env:VA_NO_OPEN) { return }
  try { Start-Process $Url } catch { }
}

# Already running? Just open it.
if (Test-Answers) {
  Write-Host "Video Anatomy is already running." -ForegroundColor White
  Write-Host "Opening $Url in your browser."
  Open-Browser
  Wait-Close
  exit 0
}

Add-RuntimeToPath
# First run, something went missing, or a daily yt-dlp update is due: run setup first.
$stamp = Join-Path $Support '.yt-dlp-updated'
$ytStale = (Test-Has 'yt-dlp') -and (-not (Test-Path $stamp) -or ((Get-Item $stamp).LastWriteTime -lt (Get-Date).AddDays(-1)))
if (-not (Find-Node) -or -not (Test-DepsOk) -or -not (Test-Has 'ffmpeg') -or $ytStale) {
  & (Join-Path $PSScriptRoot 'setup.ps1') -NoPause
  if ($LASTEXITCODE -ne 0) { Wait-Close; exit 1 }
  Add-RuntimeToPath
  if (-not (Find-Node)) { Write-Bad "Node.js is missing. Run Setup.cmd."; Wait-Close; exit 1 }
}

Clear-Host
Write-Host "Video Anatomy is starting..." -ForegroundColor White
Write-Host "Keep this window open while you work - closing it stops the app."
Write-Host ""

$server = Start-Process -FilePath $script:NodeExe -ArgumentList @('--disable-warning=ExperimentalWarning', '--import', 'tsx', 'server/index.ts') -WorkingDirectory $AppDir -NoNewWindow -PassThru
$null = $server.Handle   # keeps ExitCode available after WaitForExit (Windows PowerShell quirk)

# Wait up to 90 seconds for it to answer, then open the browser.
$ready = $false
for ($i = 0; $i -lt 180; $i++) {
  if (Test-Answers) { $ready = $true; break }
  if ($server.HasExited) { break }
  Start-Sleep -Milliseconds 500
}

if ($ready) {
  Open-Browser
  Write-Host ""
  Write-Host "  READY  " -ForegroundColor Black -BackgroundColor Green -NoNewline
  Write-Host "  Video Anatomy is running."
  Write-Host ""
  Write-Host "  Your browser should now show it. If you do not see it, copy this into the"
  Write-Host "  address bar of Chrome, Edge or Firefox:"
  Write-Host ""
  Write-Host "      $Url" -ForegroundColor White
  Write-Host ""
  Write-Host "  To quit: close this window."
  $server.WaitForExit()
  if ($server.ExitCode -ne 0) { Write-Bad "Video Anatomy stopped unexpectedly (code $($server.ExitCode))."; Wait-Close }
} else {
  if (-not $server.HasExited) {
    Write-Bad "Video Anatomy is taking unusually long to start."
    Write-Host "Try opening $Url in your browser in a minute."
    $server.WaitForExit()
  } else {
    Write-Bad "Video Anatomy could not start."
    Write-Host "The reason is in the lines above. Please send a screenshot of this window to the team."
  }
  Wait-Close
}
