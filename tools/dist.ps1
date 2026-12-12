# Builds the Windows installer: dist\Keystep-Setup-<version>.exe
# 1. builds the raw-input helper, 2. copies FFmpeg from PATH into vendor\ (bundled for Export video), 3. electron-builder.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

& "$PSScriptRoot\build-helper.ps1"
if ($LASTEXITCODE) { throw 'helper build failed' }

$ff = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
if (-not $ff) { throw 'ffmpeg is not on PATH; it gets bundled for Export video' }
New-Item -ItemType Directory -Force "$root\vendor" | Out-Null
$dst = "$root\vendor\ffmpeg.exe"
if (-not (Test-Path $dst) -or (Get-Item $ff).Length -ne (Get-Item $dst).Length) { Copy-Item $ff $dst -Force }

Push-Location $root
try {
  pnpm exec electron-builder --win nsis
  if ($LASTEXITCODE) { throw 'electron-builder failed' }
} finally { Pop-Location }
Get-ChildItem "$root\dist\*.exe" | ForEach-Object { '{0}  {1:N0} MB' -f $_.FullName, ($_.Length / 1MB) }
