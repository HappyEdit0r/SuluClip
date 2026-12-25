@echo off
title SULUBOT - Start SuluClip and SuluBot
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sulubot\win.ps1" -Do startall
echo.
pause
