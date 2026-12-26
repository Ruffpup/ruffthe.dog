@echo off
setlocal
set "RUFF_PREVIEW_LAUNCHER=%~dp0launch-party-preview.cmd"
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $launcher=$env:RUFF_PREVIEW_LAUNCHER; if (-not (Test-Path -LiteralPath $launcher)) { throw 'Launcher not found' }; $desktop=[Environment]::GetFolderPath('DesktopDirectory'); if (-not (Test-Path -LiteralPath $desktop)) { throw 'Desktop folder not found' }; $path=Join-Path $desktop 'Ruff Party - Local Test.lnk'; $shell=New-Object -ComObject WScript.Shell; $shortcut=$shell.CreateShortcut($path); if ((Test-Path -LiteralPath $path) -and $shortcut.TargetPath -ne $launcher) { throw 'A shortcut with that name already exists and has a different target.' }; $shortcut.TargetPath=$launcher; $shortcut.WorkingDirectory=(Split-Path -Parent (Split-Path -Parent $launcher)); $shortcut.Description='Start the local Ruff Events test server and open the guest and simulated Telegram pages'; $shortcut.Save(); Write-Host ('Desktop shortcut created: '+$path)"
if errorlevel 1 (
  echo Unable to create the shortcut. Check the message above.
  pause
  exit /b 1
)
