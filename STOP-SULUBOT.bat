@echo off
title SULUBOT - Stop
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sulubot\win.ps1" -Do stop
echo.
pause
