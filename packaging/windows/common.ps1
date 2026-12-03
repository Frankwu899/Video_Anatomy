# Shared by setup.ps1 and start.ps1. Windows PowerShell 5.1 compatible; keep this file ASCII.
# Everything this package installs or stores lives in ONE place outside the unzipped folder,
# so a newer zip picks up the same projects, keys and tools:
#   %LOCALAPPDATA%\Video Anatomy\
#       data\      your projects, media and settings (never touched by setup)
#       runtime\   private copies of Node.js, ffmpeg and yt-dlp, only if this PC has none

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads very slow in PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$NodeMajor = 22
$NodeMinMinor = 13
$Port = if ($env:PORT) { $env:PORT } else { '4317' }
$PkgRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)   # app\windows -> app -> package
$AppDir = Join-Path $PkgRoot 'app'
$Support = if ($env:VA_SUPPORT_DIR) { $env:VA_SUPPORT_DIR } else { Join-Path $env:LOCALAPPDATA 'Video Anatomy' }
$Runtime = Join-Path $Support 'runtime'
if (-not $env:VA_DATA_DIR) { $env:VA_DATA_DIR = Join-Path $Support 'data' }
$Arch = 'x64'
if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { $Arch = 'arm64' }

function Write-Ok([string]$Text)   { Write-Host "  [ok] $Text" -ForegroundColor Green }
function Write-Miss([string]$Text) { Write-Host "  [..] $Text" -ForegroundColor Yellow }
function Write-Bad([string]$Text)  { Write-Host ""; Write-Host $Text -ForegroundColor Red }
function Wait-Close { if ([Environment]::UserInteractive) { Write-Host ""; [void](Read-Host 'Press Enter to close this window') } }

# Private tools first, then anything already installed (including winget's shortcuts folder).
function Add-RuntimeToPath {
  $dirs = @(
    (Join-Path $Runtime 'node'),
    (Join-Path $Runtime 'ffmpeg\bin'),
    (Join-Path $Runtime 'bin'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links')
  )
  foreach ($d in $dirs) {
    if ((Test-Path $d) -and -not (($env:Path -split ';') -contains $d)) { $env:Path = "$d;$env:Path" }
  }
}

function Test-Has([string]$Name) { return [bool](Get-Command $Name -ErrorAction SilentlyContinue) }

function Test-NodeOk([string]$Exe) {
  try {
    $v = (& $Exe -v 2>$null)
    if (-not $v) { return $false }
    $parts = $v.TrimStart('v').Split('.')
    $major = [int]$parts[0]; $minor = [int]$parts[1]
    return ($major -gt $NodeMajor) -or ($major -eq $NodeMajor -and $minor -ge $NodeMinMinor)
  } catch { return $false }
}

# Sets $script:NodeExe to a usable Node.js: the private copy first, then one already installed.
function Find-Node {
  $script:NodeExe = $null
  $private = Join-Path $Runtime 'node\node.exe'
  if ((Test-Path $private) -and (Test-NodeOk $private)) { $script:NodeExe = $private; return $true }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and (Test-NodeOk $cmd.Source)) { $script:NodeExe = $cmd.Source; return $true }
  return $false
}

function Test-DepsOk {
  $mod = Join-Path $AppDir 'node_modules'
  $stamp = Join-Path $mod '.package-lock.json'
  if (-not ((Test-Path (Join-Path $mod 'express')) -and (Test-Path (Join-Path $mod 'tsx')) -and (Test-Path $stamp))) { return $false }
  return (Get-Item $stamp).LastWriteTimeUtc -gt (Get-Item (Join-Path $AppDir 'package-lock.json')).LastWriteTimeUtc
}

function Test-Answers {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$Port/api/system/status"
    return $r.StatusCode -eq 200
  } catch { return $false }
}

# A small text file from the web (checksum lists), read as text whatever its content type.
function Get-WebText([string]$Url) {
  $tmp = [IO.Path]::GetTempFileName()
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $tmp
    return [IO.File]::ReadAllText($tmp)
  } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}

# The expected SHA-256 for a file name in a "hash  name" checksum list.
function Get-Checksum([string]$Sums, [string]$FileName) {
  foreach ($line in ($Sums -split "`n")) {
    $parts = $line.Trim() -split '\s+'
    if ($parts.Count -ge 2 -and $parts[1].TrimStart('*') -eq $FileName) { return $parts[0].ToLower() }
  }
  return $null
}

# Download and check against the publisher's checksum; a mismatch deletes the file and stops.
function Get-Verified([string]$Url, [string]$Dest, [string]$Sha) {
  if (-not $Sha) { throw "No checksum was published for $Url" }
  Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Dest
  $got = (Get-FileHash -Algorithm SHA256 -Path $Dest).Hash.ToLower()
  if ($got -ne $Sha) { Remove-Item $Dest -Force; throw "The download from $Url was incomplete or altered." }
}

# Extract a zip that contains one top folder, and put that folder's contents at $Target.
function Expand-Into([string]$Zip, [string]$Target) {
  $tmp = "$Target.tmp"
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  Expand-Archive -Path $Zip -DestinationPath $tmp -Force
  $inner = Get-ChildItem $tmp | Select-Object -First 1
  if (Test-Path $Target) { Remove-Item $Target -Recurse -Force }
  Move-Item $inner.FullName $Target
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
