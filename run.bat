@echo off
chcp 65001 >nul
title Minecraft Launcher
cd /d "%~dp0"

set "PS=powershell"
where pwsh >nul 2>nul
if not errorlevel 1 set "PS=pwsh"

"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
if errorlevel 1 (
  echo.
  echo [ERROR] Startup failed. See messages above.
  pause
  exit /b 1
)
exit /b 0
