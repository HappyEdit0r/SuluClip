; Builds SuluClip-Setup.exe (see .github/workflows/release.yml).
; It puts SuluClip in the user's own app folder, then runs SuluClip.bat to finish setting up.
Unicode true
!include "MUI2.nsh"
Name "SuluClip"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\SuluClip"
SetCompressor /SOLID lzma
BrandingText "SuluClip"
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "SuluClip"
VIAddVersionKey "FileDescription" "SuluClip Setup"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "MIT License. Based on PeakCut (MIT)."
!define MUI_ICON "${SRC}\web\brand\suluclip.ico"
!define MUI_UNICON "${SRC}\web\brand\suluclip.ico"
!define UKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SuluClip"
!define MUI_WELCOMEPAGE_TITLE "Install SuluClip"
!define MUI_WELCOMEPAGE_TEXT "SuluClip turns long videos and live streams into short vertical clips with captions.$\r$\n$\r$\nIt goes in your own app folder, so no administrator password is needed. If SuluClip is open now, close it first (Settings, App, Close SuluClip).$\r$\n$\r$\nInstalling over an older SuluClip keeps your videos, clips and settings."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${SRC}\LICENSE"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Almost done"
!define MUI_FINISHPAGE_TEXT "Next, a window opens to finish setting up. It asks before installing Python or ffmpeg if you don't have them, and downloads about 130 MB."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Finish setup and open SuluClip"
!define MUI_FINISHPAGE_RUN_FUNCTION Launch
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro RemoveProgram
  RMDir /r "$INSTDIR\studio"
  RMDir /r "$INSTDIR\web"
  RMDir /r "$INSTDIR\deploy"
  RMDir /r "$INSTDIR\skills"
  RMDir /r "$INSTDIR\tools"
  RMDir /r "$INSTDIR\docs"
!macroend

Function Launch
  SetOutPath "$INSTDIR"
  ExecShell "open" "$INSTDIR\SuluClip.bat"
FunctionEnd

Section
  !insertmacro RemoveProgram
  ; so the next start checks the packages again and makes the icon again
  Delete "$INSTDIR\.venv\suluclip-ready.txt"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*"
  File "${SRC}\.env.example"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\SuluClip.lnk" "$INSTDIR\SuluClip.bat" "" "$INSTDIR\web\brand\suluclip.ico"
  CreateShortcut "$SMPROGRAMS\SuluClip.lnk" "$INSTDIR\SuluClip.bat" "" "$INSTDIR\web\brand\suluclip.ico"
  WriteRegStr HKCU "${UKEY}" "DisplayName" "SuluClip"
  WriteRegStr HKCU "${UKEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UKEY}" "DisplayIcon" "$INSTDIR\web\brand\suluclip.ico"
  WriteRegStr HKCU "${UKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro RemoveProgram
  RMDir /r "$INSTDIR\.venv"
  RMDir /r "$INSTDIR\__pycache__"
  Delete "$INSTDIR\*.md"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\VERSION"
  Delete "$INSTDIR\Dockerfile"
  Delete "$INSTDIR\docker-compose.yml"
  Delete "$INSTDIR\requirements.txt"
  Delete "$INSTDIR\start.py"
  Delete "$INSTDIR\SuluClip.bat"
  Delete "$INSTDIR\*-SuluAI.bat"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "SuluClip"
  Delete "$INSTDIR\.env.example"
  Delete "$DESKTOP\SuluClip.lnk"
  Delete "$SMPROGRAMS\SuluClip.lnk"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${UKEY}"
  ; videos, clips and keys (data, .env, storage.json) are the person's own: never deleted here
  RMDir "$INSTDIR"
  IfFileExists "$INSTDIR\data\*.*" 0 done
  IfSilent done
  MessageBox MB_OK "SuluClip is removed. Your videos, clips and settings are still in:$\r$\n$INSTDIR$\r$\n$\r$\nDelete that folder yourself if you don't want them."
  done:
SectionEnd
