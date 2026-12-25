@echo off
title SULUBOT - OBS bridge
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sulubot\win.ps1" -Do bridge
echo.
pause
