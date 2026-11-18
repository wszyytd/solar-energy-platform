@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 22 or newer, then run this file again.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo Build not found. Run npm.cmd ci and npm.cmd run build first.
  pause
  exit /b 1
)
node serve-demo.mjs --open
if errorlevel 1 pause
