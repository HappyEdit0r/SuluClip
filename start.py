"""What SuluClip.bat runs: finish setting SuluClip up if needed, then open it.

With --update (studio/apply_update.py runs it so, after a new version was put in place) nobody is there to ask: it only
installs what changed and starts SuluClip in the background, without opening a window.

Runs with the Python in .venv. The first time (and whenever requirements.txt changes) it installs what SuluClip needs,
offers to install ffmpeg, and makes the desktop icon. After that it goes straight to opening the dashboard."""
import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DONE = ROOT / ".venv" / "suluclip-ready.txt"
LOOK, GONE = 30, 180      # seconds: how often SuluClip is looked for, and how long it is away before that is a crash
LONGEST = 100       # Windows can't load the speech library from a folder whose path is much longer than this


def say(text: str = "") -> None:
    print("  " + text if text else "", flush=True)


def yes(question: str) -> bool:
    try:
        return input(f"  {question} [Y/N] ").strip().lower() in ("y", "yes")
    except EOFError:
        return False


def wanted() -> str:
    return hashlib.sha256((ROOT / "requirements.txt").read_bytes()).hexdigest()


def ready() -> bool:
    try:
        return DONE.read_text(encoding="utf-8").strip() == wanted()
    except OSError:
        return False


def install() -> bool:
    say("Installing what SuluClip needs (about 130 MB). This happens once and takes a few minutes.")
    say()
    r = subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "-r", "requirements.txt"], cwd=ROOT)
    say()
    if r.returncode != 0:
        say("That didn't finish. Check your internet connection, then start SuluClip again.")
        return False
    return True


def ffmpeg() -> bool:
    """Is ffmpeg here? Offers to install it on Windows. SuluClip still opens without it, but can't make clips."""
    from studio import tools
    if not tools.setup():
        return True
    say("SuluClip cuts video with ffmpeg, a free program that isn't on this computer yet.")
    if os.name == "nt" and shutil.which("winget"):
        if yes("Install ffmpeg now with Windows' own installer (winget)?"):
            subprocess.run(["winget", "install", "-e", "--id", "Gyan.FFmpeg", "--accept-package-agreements",
                            "--accept-source-agreements"])
            if not tools.setup():
                return True
            say("ffmpeg still can't be found. Restart the computer, then open SuluClip again.")
            return False
    say(tools.HELP)
    return False


def icon() -> None:
    from studio import config, shortcut
    try:
        shortcut.create(config.PORT)
        say("The SuluClip icon is on your desktop and in the Start menu.")
    except Exception as e:  # noqa: BLE001 - only the icon: SuluClip itself still opens
        say(f"The desktop icon couldn't be made ({e}). You can make it later in Settings, App.")


def update() -> int:
    os.chdir(ROOT)
    if not ready():
        if not install():
            return 1
        icon()
        DONE.write_text(wanted(), encoding="utf-8")
    from studio import config, launch
    launch._start(config.PORT)
    return 0


def background() -> int:
    """What Windows runs when you sign in, if Start with Windows is on (AI page): SuluClip in the background, no window. It
    stays and looks every half minute: a SuluClip that ended by itself (a crash) is started again, one that was closed on
    purpose or is being updated is left alone. Five starts in an hour that didn't last are enough."""
    import time
    os.chdir(ROOT)
    if not ready():
        return 1                                  # not set up, or something new to install: that is done with a window open
    from studio import config, launch, shortcut
    if not shortcut.only_one("background"):
        return 0
    if not launch._running(config.PORT):
        launch._start(config.PORT)
    down, starts = 0, []
    while shortcut.autostart() or os.name != "nt":
        time.sleep(LOOK)
        if launch._running(config.PORT) or (config.DATA_DIR / "closed").exists() or not ready():
            down = 0
            continue
        down += LOOK
        if down < GONE:                           # starting up, or being updated
            continue
        starts = [t for t in starts if time.time() - t < 3600]
        if len(starts) >= 5:
            return 1
        starts.append(time.time())
        down = 0
        launch._start(config.PORT)
    return 0


def main() -> int:
    if "--update" in sys.argv[1:]:
        return update()
    if "--background" in sys.argv[1:]:
        return background()
    os.chdir(ROOT)
    if not (3, 11) <= sys.version_info[:2] <= (3, 13):
        say(f"SuluClip needs Python 3.11, 3.12 or 3.13. This is {sys.version.split()[0]}.")
        return 1
    if os.name == "nt" and len(str(ROOT)) > LONGEST:
        say("This folder's path is too long for Windows to load the speech model:")
        say(str(ROOT))
        say("Move the SuluClip folder somewhere short, such as C:\\suluclip, and start it from there.")
        return 1
    if not ready():
        if not install():
            return 1
        has_ffmpeg = ffmpeg()
        icon()
        DONE.write_text(wanted(), encoding="utf-8")
        say()
        say("SuluClip is ready. The first time it runs it also downloads the speech model (about 480 MB).")
        say("In the dashboard, open the AI page and paste your AI key: no clips are made without one.")
        if not has_ffmpeg:
            say("Clips also need ffmpeg: the dashboard shows how to add it.")
        say()
    say("Opening SuluClip...")
    from studio import launch
    launch.main([])
    return 0


if __name__ == "__main__":
    sys.exit(main())
