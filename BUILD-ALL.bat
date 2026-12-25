@echo off
title SULUBOT - Build
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sulubot\win.ps1" -Do build
echo.
pause
