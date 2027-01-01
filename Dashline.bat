@echo off
rem Double-click to play Dashline on Windows.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Dashline needs Node 22.12 or newer. Get it from https://nodejs.org
  pause
  exit /b 1
)
node bin\dashline.mjs
if errorlevel 1 pause
