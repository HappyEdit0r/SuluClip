@echo off
title SULUBOT - Test
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sulubot\win.ps1" -Do testbot
echo.
pause
