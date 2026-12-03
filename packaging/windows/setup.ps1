# Video Anatomy - setup and environment check for Windows.
# Safe to run as often as you like: it only installs what is missing. Needs no administrator rights.
param([switch]$NoPause)
. (Join-Path $PSScriptRoot 'common.ps1')
$ErrorActionPreference = 'Continue'

Write-Host ""
Write-Host "Video Anatomy - setup" -ForegroundColor White
Write-Host "Checking this PC. Anything missing is installed for you."
Write-Host ""

New-Item -ItemType Directory -Force -Path $Support, $env:VA_DATA_DIR, $Runtime, (Join-Path $Runtime 'bin') | Out-Null
# Files from a downloaded zip carry a "came from the internet" mark; clear it once so
# Windows stops asking about them on every start.
try { Get-ChildItem -Path $PkgRoot -Recurse -File | Unblock-File -ErrorAction SilentlyContinue } catch { }
Add-RuntimeToPath
$Problems = 0

# ---------- 1. Node.js (runs the app) ----------
if (Find-Node) {
  Write-Ok "Node.js $(& $script:NodeExe -v)"
} else {
  Write-Miss "Node.js $NodeMajor.$NodeMinMinor or newer not found - downloading a private copy (about 30 MB, no administrator rights needed)"
  try {
    $base = "https://nodejs.org/dist/latest-v$NodeMajor.x"
    $sums = Get-WebText "$base/SHASUMS256.txt"
    $name = ($sums -split "`n" | ForEach-Object { ($_.Trim() -split '\s+')[-1] } | Where-Object { $_ -match "^node-v[\d.]+-win-$Arch\.zip$" } | Select-Object -First 1)
    if (-not $name) { throw "No Node.js download was found for this PC." }
    $zip = Join-Path $Runtime $name
    Get-Verified "$base/$name" $zip (Get-Checksum $sums $name)
    Expand-Into $zip (Join-Path $Runtime 'node')
    Remove-Item $zip -Force
    Add-RuntimeToPath
    if (Find-Node) { Write-Ok "Node.js $(& $script:NodeExe -v) installed" } else { throw "Node.js did not start after installing." }
  } catch {
    Write-Bad "Node.js could not be installed: $($_.Exception.Message)"
    $Problems++
  }
}

# ---------- 2. ffmpeg (previews, recognition, draft videos) ----------
if ((Test-Has 'ffmpeg') -and (Test-Has 'ffprobe')) {
  Write-Ok "ffmpeg"
} else {
  Write-Miss "ffmpeg not found - downloading a private copy (about 200 MB, one time)"
  $ffOk = $false
  try {
    $base = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest'
    $name = if ($Arch -eq 'arm64') { 'ffmpeg-master-latest-winarm64-gpl.zip' } else { 'ffmpeg-master-latest-win64-gpl.zip' }
    $sums = Get-WebText "$base/checksums.sha256"
    $zip = Join-Path $Runtime $name
    Get-Verified "$base/$name" $zip (Get-Checksum $sums $name)
    Expand-Into $zip (Join-Path $Runtime 'ffmpeg')
    Remove-Item $zip -Force
    Add-RuntimeToPath
    $ffOk = (Test-Has 'ffmpeg') -and (Test-Has 'ffprobe')
  } catch {
    Write-Miss "The download did not work ($($_.Exception.Message)). Trying winget instead."
  }
  if (-not $ffOk -and (Test-Has 'winget')) {
    & winget install --exact --id Gyan.FFmpeg --scope user --silent --accept-source-agreements --accept-package-agreements | Out-Host
    Add-RuntimeToPath
    $ffOk = (Test-Has 'ffmpeg') -and (Test-Has 'ffprobe')
  }
  if ($ffOk) { Write-Ok "ffmpeg installed" } else {
    Write-Bad "ffmpeg could not be installed. Check your internet connection and run Setup again."
    $Problems++
  }
}

# ---------- 3. yt-dlp (Discover, downloading videos from links) - optional ----------
$ytPrivate = Join-Path $Runtime 'bin\yt-dlp.exe'
$stamp = Join-Path $Support '.yt-dlp-updated'
if (Test-Has 'yt-dlp') {
  Write-Ok "yt-dlp"
  # Video sites change often and an old yt-dlp stops working with them: update at most once a day.
  $stale = -not (Test-Path $stamp) -or ((Get-Item $stamp).LastWriteTime -lt (Get-Date).AddDays(-1))
  if ($stale -and (Test-Path $ytPrivate)) {
    Write-Miss "Checking for a newer yt-dlp..."
    & $ytPrivate -U 2>&1 | Out-Null
  }
  if ($stale) { Set-Content -Path $stamp -Value (Get-Date).ToString('o') }
} else {
  Write-Miss "yt-dlp not found - downloading it (about 20 MB)"
  try {
    $base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
    $name = if ($Arch -eq 'arm64') { 'yt-dlp_arm64.exe' } else { 'yt-dlp.exe' }
    $sums = Get-WebText "$base/SHA2-256SUMS"
    Get-Verified "$base/$name" $ytPrivate (Get-Checksum $sums $name)
    Set-Content -Path $stamp -Value (Get-Date).ToString('o')
    Add-RuntimeToPath
    Write-Ok "yt-dlp installed"
  } catch {
    # Optional: needed for Discover and downloading from links. The app works without it.
    Write-Miss "yt-dlp could not be installed. Everything works except Discover and downloading from links."
  }
}

# ---------- 4. The app's own components ----------
if ($script:NodeExe) {
  if (Test-DepsOk) {
    Write-Ok "App components"
  } else {
    Write-Miss "Installing app components (about a minute)..."
    $npm = Join-Path (Split-Path -Parent $script:NodeExe) 'npm.cmd'
    if (-not (Test-Path $npm)) { $npm = 'npm' }
    Push-Location $AppDir
    try {
      & $npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error | Out-Host
      if ($LASTEXITCODE -eq 0 -and (Test-DepsOk)) { Write-Ok "App components installed" } else { throw "npm reported an error." }
    } catch {
      Write-Bad "App components could not be installed. Check your internet connection and run Setup again."
      $Problems++
    } finally { Pop-Location }
  }
}

Write-Host ""
if ($Problems -eq 0) {
  Write-Host "Everything is ready." -ForegroundColor Green
  Write-Host "Double-click 'Start Video Anatomy.cmd' to open the app."
  Write-Host "Your projects are kept in: $env:VA_DATA_DIR"
} else {
  Write-Host "Setup did not finish." -ForegroundColor Red
  Write-Host "Fix the item marked above and run Setup again - finished steps are not repeated."
}
if (-not $NoPause) { Wait-Close }
exit $Problems
