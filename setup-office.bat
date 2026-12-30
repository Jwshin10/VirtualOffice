@echo off
rem Drag a project's folder onto this file to set up its office. Double-click it to update every office on this PC.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and try again.
  pause
  exit /b 1
)
if "%~1"=="" (node "%~dp0setup.mjs") else (node "%~dp0setup.mjs" "%~1")
pause
