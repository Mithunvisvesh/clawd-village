@echo off
rem One-click start for Windows: double-click this, or the desktop shortcut that
rem "npm run shortcut" makes. Opens the village, starting the server first in a
rem minimized window ("clawd-village server") if it isn't running. Close that
rem window to stop the server.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo clawd-village needs Node.js 20 or later: https://nodejs.org
  powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show('clawd-village needs Node.js 20 or later: https://nodejs.org', 'Clawd Village')"
  exit /b 1
)
rem launch.mjs shows its own message box if something goes wrong.
node launch.mjs
