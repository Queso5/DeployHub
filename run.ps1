# One-command dev on Windows (native Electron).
$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
Set-Location $Root

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js 22+ is required: https://nodejs.org" -ForegroundColor Yellow
  exit 1
}

if (-not (Test-Path "$Root\node_modules")) {
  npm ci
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "Starting DeployHub..." -ForegroundColor Cyan
npm run dev