@echo off
title SULUBOT - Package
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sulubot\win.ps1" -Do package
echo.
pause
