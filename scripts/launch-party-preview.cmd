@echo off
setlocal
title Ruff Events - Local Test
cd /d "%~dp0.."
node "%~dp0launch-party-preview.mjs"
if errorlevel 1 (
  echo.
  echo Preview did not start. Check the message above.
  pause
)
