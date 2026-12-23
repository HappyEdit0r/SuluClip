"""Put a SuluClip icon on the desktop (and in the Start menu), so it opens like any app."""
import os
import subprocess
import sys
from pathlib import Path

from . import config

ICON = config.ROOT / "web" / "brand" / "suluclip.ico"

# Everything is handed to PowerShell through environment variables, so no folder name is ever read as a command.
_WINDOWS = r"""
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$made = @()
foreach ($folder in $env:PC_FOLDERS.Split('|')) {
  if (-not $folder) { $folder = [Environment]::GetFolderPath('Desktop'); $menu = [Environment]::GetFolderPath('Programs'); $list = @($folder, $menu) } else { $list = @($folder) }
  foreach ($f in $list) {
    $path = Join-Path $f 'SuluClip.lnk'
    $link = $shell.CreateShortcut($path)
    $link.TargetPath = $env:PC_TARGET
    $link.Arguments = $env:PC_ARGS
    $link.WorkingDirectory = $env:PC_ROOT
    $link.IconLocation = $env:PC_ICON
    $link.Description = 'SuluClip'
    $link.Save()
    $made += $path
  }
}
$made -join "`n"
"""


def _target() -> str:
    p = Path(sys.executable)
    quiet = p.with_name("pythonw.exe")             # no black window when the icon is clicked
    return str(quiet if quiet.is_file() else p)


def _arguments(port: int) -> list:
    """What the icon runs. A data or models folder given only to this run (not written in .env or storage.json) is
    written into the icon, or it would open an empty SuluClip with none of the videos or keys."""
    args = ["-m", "studio.launch", "--port", str(int(port))]
    try:
        written = (config.ROOT / ".env").read_text(encoding="utf-8")
    except OSError:
        written = ""
    for name, flag in (("SULUCLIP_DATA", "--data"), ("SULUCLIP_MODELS", "--models")):
        value = os.environ.get(name, "")
        if value and name not in written:
            args += [flag, str(Path(value).resolve())]
    return args


def create(port: int, folder: str = "") -> list:
    """Make the icon; returns where it was put. `folder` is only for testing."""
    parts = _arguments(port)
    args = subprocess.list2cmdline(parts)
    if os.name == "nt":
        env = {**os.environ, "PC_FOLDERS": folder, "PC_TARGET": _target(), "PC_ARGS": args, "PC_ROOT": str(config.ROOT), "PC_ICON": str(ICON)}
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _WINDOWS], env=env, capture_output=True,
                           text=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
        if r.returncode != 0:
            raise RuntimeError("Windows didn't let SuluClip make the icon.")
        return [line.strip() for line in r.stdout.splitlines() if line.strip()]
    import shlex
    run = f"cd {shlex.quote(str(config.ROOT))} && exec {shlex.quote(sys.executable)} {shlex.join(parts)}"
    if sys.platform == "darwin":
        out = Path(folder or Path.home() / "Desktop") / "SuluClip.command"
        out.write_text(f"#!/bin/sh\n{run}\n", encoding="utf-8")
    else:
        out = Path(folder or Path.home() / ".local/share/applications") / "suluclip.desktop"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text("[Desktop Entry]\nType=Application\nName=SuluClip\n"
                       f"Exec=sh -c {shlex.quote(run)}\nIcon={config.ROOT / 'web/brand/favicon.svg'}\nTerminal=false\n", encoding="utf-8")
    out.chmod(0o755)
    return [str(out)]


# ---------------------------------------------------------------- Start with Windows (off until switched on, on the AI page)
_RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"


def autostart():
    """Is SuluClip started when you sign in to Windows? None where that isn't offered (not Windows)."""
    if os.name != "nt":
        return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN) as k:
            return str(config.ROOT / "start.py").lower() in str(winreg.QueryValueEx(k, "SuluClip")[0]).lower()
    except OSError:
        return False


def set_autostart(on: bool) -> None:
    """Only for this Windows account, in the list that Task Manager shows under Startup apps."""
    if os.name != "nt":
        raise RuntimeError("Only on Windows.")
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _RUN) as k:
        if on:
            winreg.SetValueEx(k, "SuluClip", 0, winreg.REG_SZ, subprocess.list2cmdline([_target(), str(config.ROOT / "start.py"), "--background"]))
        else:
            try:
                winreg.DeleteValue(k, "SuluClip")
            except FileNotFoundError:
                pass
    if on:                                         # looked after from now on, not only after the next sign-in
        subprocess.Popen([_target(), str(config.ROOT / "start.py"), "--background"], cwd=config.ROOT, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)


_only = []


def only_one(name: str) -> bool:
    """True for the first program that asks with this name (for this SuluClip folder), until it ends."""
    f = open(config.DATA_DIR / f"{name}.lock", "a+")  # noqa: SIM115 - held until this program ends
    try:
        if os.name == "nt":
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        return False
    _only.append(f)
    return True
