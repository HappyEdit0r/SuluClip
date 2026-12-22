@echo off
setlocal EnableExtensions DisableDelayedExpansion
title SuluClip
cd /d "%~dp0"

echo.
echo   SuluClip
echo   --------
echo.

if exist "studio\server.py" goto haveFiles
echo   The rest of SuluClip isn't next to this file.
echo   If you opened it inside a ZIP, right-click the ZIP, choose "Extract All", then run SuluClip.bat from there.
goto failed
:haveFiles

set "VPY=%~dp0.venv\Scripts\python.exe"
if not exist "%VPY%" goto setup
"%VPY%" -c "import sys" >nul 2>&1
if not errorlevel 1 goto run
echo   The Python that SuluClip was using is gone. Setting it up again; your videos and clips are kept.
rmdir /s /q "%~dp0.venv"

:setup
call :findPython
if defined PY goto makeVenv
echo   SuluClip needs Python 3.12, a free program from python.org. It isn't on this computer yet.
where winget >nul 2>&1
if errorlevel 1 goto noWinget
choice /c YN /n /m "  Install Python 3.12 now with Windows' own installer (winget)? [Y/N] "
if errorlevel 2 goto noPython
winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
call :findPython
if defined PY goto makeVenv
echo.
echo   Python can't be found yet. If its setup finished, close this window and open SuluClip again.
goto failed

:makeVenv
echo   Setting up SuluClip for the first time...
%PY% -m venv "%~dp0.venv"
if errorlevel 1 goto venvFailed

:run
"%VPY%" "%~dp0start.py"
if errorlevel 1 goto failed
exit /b 0

:venvFailed
echo   SuluClip couldn't make its own Python folder here. Check that this folder isn't read-only.
goto failed

:noWinget
echo   This Windows has no winget. Get Python 3.12 (64-bit) from https://www.python.org/downloads/windows/
goto noPythonEnd
:noPython
echo   Nothing was installed. You can also get Python 3.12 (64-bit) from https://www.python.org/downloads/windows/
:noPythonEnd
echo   Then open SuluClip again.
goto failed

:failed
echo.
pause
exit /b 1

rem ---- a 64-bit Python 3.11 to 3.13, or nothing: SuluClip's packages don't install on other versions
:findPython
set "PY="
for %%V in (3.12 3.13 3.11) do if not defined PY call :try py -%%V
for %%V in (312 313 311) do if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe" call :try "%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe"
for %%V in (312 313 311) do if not defined PY if exist "%ProgramFiles%\Python%%V\python.exe" call :try "%ProgramFiles%\Python%%V\python.exe"
if not defined PY call :try python
exit /b 0

:try
%* -c "import sys; sys.exit(0 if (3,11) <= sys.version_info[:2] <= (3,13) and sys.maxsize > 2**32 else 1)" >nul 2>&1
if not errorlevel 1 set "PY=%*"
exit /b 0
