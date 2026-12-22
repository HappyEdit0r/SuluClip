"""Installs a new SuluClip over this one, for copies that came from SuluClip-Setup.exe (see updates.py).

    python -m studio.apply_update <the new setup file> <its version> <port> <data folder>

Started by SuluClip just before it ends. It waits for SuluClip to be gone, keeps a copy of the program, runs the setup
file without its window, and starts SuluClip again. If the new version doesn't answer, the copy is put back and that is
started instead, so there is always a SuluClip that works. Videos, clips, keys and settings are never touched.
Only Python's own library is used: SuluClip's files are being replaced while this runs."""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NOT_OURS = {"data", ".venv", ".env", "storage.json", "Uninstall.exe", "__pycache__"}      # never copied, never put back
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def say(text):
    print(time.strftime("%Y-%m-%d %H:%M:%S ") + text, flush=True)


def answers(port) -> bool:
    try:
        return urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=3).status == 200
    except OSError:
        return False


def wait(port, up: bool, seconds: int) -> bool:
    until = time.time() + seconds
    while time.time() < until:
        if answers(port) == up:
            return True
        time.sleep(1)
    return False


def program(data: Path) -> list:
    """The files and folders that are SuluClip itself."""
    return [p for p in ROOT.iterdir() if p.name not in NOT_OURS and p.resolve() != data]


def copy(p: Path, to: Path):
    if p.is_dir():
        shutil.copytree(p, to, ignore=shutil.ignore_patterns("__pycache__"))
    else:
        shutil.copy2(p, to)


def begin(port) -> bool:
    """Start the SuluClip that is in the folder now (installing what it needs first), and see that it answers."""
    env = {**os.environ, "SULUCLIP_PORT": str(port), "PYTHONIOENCODING": "utf-8"}
    r = subprocess.run([sys.executable, "start.py", "--update"], cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                       stdout=sys.stdout, stderr=sys.stderr, creationflags=NO_WINDOW, timeout=1800)
    return r.returncode == 0 and wait(port, True, 180)


def stop(port):
    """End a new version that started but isn't right, so the old one can have its place."""
    try:
        r = urllib.request.Request(f"http://127.0.0.1:{port}/api/app/quit", data=b"{}", method="POST",
                                   headers={"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}"})
        urllib.request.urlopen(r, timeout=5)
    except OSError:
        pass
    wait(port, False, 20)


def main(setup: str, version: str, port: str, data: str) -> int:
    folder, keep = Path(data).resolve() / "update", Path(data).resolve() / "update" / "previous"
    if not wait(port, False, 90):
        say("SuluClip didn't close, so nothing was changed.")
        return 1
    shutil.rmtree(keep, ignore_errors=True)
    keep.mkdir(parents=True)
    for p in program(Path(data).resolve()):
        copy(p, keep / p.name)
    try:
        say(f"Installing {version}")
        r = subprocess.run([setup, "/S"], timeout=600)
        now = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
        if r.returncode or now != version:
            raise RuntimeError(f"The setup file didn't finish (code {r.returncode}, version {now}).")
        if not begin(port):
            raise RuntimeError("The new version did not start.")
        say(f"SuluClip {version} is running")
        shutil.rmtree(keep, ignore_errors=True)
        Path(setup).unlink(missing_ok=True)
        return 0
    except Exception as e:  # noqa: BLE001 - whatever went wrong, the version that worked comes back
        say(f"{e} Putting the old version back")
        stop(port)
        for p in program(Path(data).resolve()):
            if (keep / p.name).exists():
                shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
        for p in keep.iterdir():
            if p.is_dir():
                shutil.copytree(p, ROOT / p.name, dirs_exist_ok=True)
            else:
                shutil.copy2(p, ROOT / p.name)
        folder.joinpath("failed.json").write_text(json.dumps({"version": version, "error": f"{e} The version you had is back."}), encoding="utf-8")
        ok = begin(port)
        say("The old version is running" if ok else "The old version did not start either")
        return 1


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:5]))
