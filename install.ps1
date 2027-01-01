# Installs Dashline and the "dashline" command on Windows.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Dashline needs Node 22.12 or newer. Get it from https://nodejs.org'
  exit 1
}
function Invoke-Npm {
  # npm.cmd avoids the PowerShell script policy that can block npm.ps1
  & npm.cmd @args
  if ($LASTEXITCODE -ne 0) { Write-Host "npm $args failed."; exit 1 }
}
Invoke-Npm install --include=dev --no-audit --no-fund
Invoke-Npm run build
Invoke-Npm install -g .
Write-Host ''
Write-Host 'Done. Type: dashline'
