@echo off
setlocal EnableExtensions DisableDelayedExpansion
title SULU AI Engine
cd /d "%~dp0"
echo.
echo   SULU AI Engine: check and repair
echo.
set "VPY=%~dp0.venv\Scripts\python.exe"
if exist "%VPY%" goto go
echo   SuluClip isn't set up yet. Open SuluClip.bat once (it sets everything up), then run this again.
echo.
if not defined SULUCLIP_QUIET pause
exit /b 1
:go
set PYTHONIOENCODING=utf-8
"%VPY%" -m studio.engine repair %*
set "CODE=%ERRORLEVEL%"
echo.
if not defined SULUCLIP_QUIET pause
exit /b %CODE%
