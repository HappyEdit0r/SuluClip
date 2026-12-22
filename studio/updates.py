"""Is there a newer SuluClip? Compares the version running here with the latest on GitHub, once a minute.

The version here is the git commit this folder was on when SuluClip started (read straight from .git, no git
program needed). Each minute, in the background, SuluClip asks GitHub which commit the project is on now: one small
request to the same address `git` itself uses, which has no hourly allowance to run out of. Only when that commit
changes does it ask GitHub's API what was added, to show the list. Nothing about this computer or its users is
sent. The owner sees a notice in the dashboard within a minute or two, with no restart.

Installed with SuluClip-Setup.exe (Windows) there is no .git: the file VERSION says which version this is, and the
newest one is asked for every five minutes, in two places: SuluClip's own update page (FEED, put on the website by the
Release workflow, so it works while the repository is private) and the repository's Releases page. Update now downloads
that SuluClip-Setup.exe, checks it against the SHA-256 fingerprint given for it, and hands over to
studio/apply_update.py, which installs it and puts the old version back if the new one can't start.

    SULUCLIP_UPDATE_FEED     the update page to use instead ("0": only the repository)

    SULUCLIP_UPDATE_REPO     where to look, as name/repository (it has to be public, or nothing is found)
    SULUCLIP_UPDATE_BRANCH   which branch (default: main)
    SULUCLIP_UPDATE_CHECK=0  never look

The owner can also update from the dashboard (**Update now**), or have it **Update automatically**: on by default when
installed with the setup file, off by default otherwise. That waits until nobody is working in SuluClip.
Updating fetches the new version, then the requirements if they changed, then SuluClip starts itself again. It only
happens while nothing is recording or making clips, and if the new version can't start, the old one is put back.

Someone who changed SuluClip's own files is still updated. Their changes are saved first (data/my-changes, and a git
ref under refs/suluclip), then put back on top of the new version. If they no longer fit, or SuluClip can't start with
them, the new version runs without them and the dashboard says where they are."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import hashlib

import httpx

from . import config

REPO = (config.env("SULUCLIP_UPDATE_REPO") or "kanwarjotsahota01-a11y/SuluClip").strip().strip("/")
BRANCH = (config.env("SULUCLIP_UPDATE_BRANCH") or "main").strip()
ON = config.env("SULUCLIP_UPDATE_CHECK", "1") != "0" and bool(re.fullmatch(r"[\w.\-]+/[\w.\-]+", REPO))
EVERY = 60
API = (config.env("SULUCLIP_UPDATE_API") or "https://api.github.com").rstrip("/")
SETUP_NAME = "SuluClip-Setup.exe"
SETUP_EVERY = 300             # GitHub allows 60 of these questions an hour from one address
_HOME = "kanwarjotsahota01-a11y/SuluClip"
# latest.json (the same shape as GitHub's answer about a release) and the setup file, on SuluClip's website. The address is
# not linked anywhere. Not used by a copy that was pointed at another repository.
FEED = (config.env("SULUCLIP_UPDATE_FEED") or ("https://suluclip.vercel.app/updates/516309bc2babbd5cf44d1295"
        if REPO.lower() == _HOME.lower() and API == "https://api.github.com" else "")).rstrip("/")
FEED = "" if FEED == "0" else FEED
UA = {"User-Agent": "SuluClip-update-check"}
_state = {"checked": 0.0, "result": None, "seen": "", "notes": None, "reached": None, "asset": None}
_lock = threading.Lock()
_started = False


def current() -> str:
    """The commit this folder is on now, or "" when it was not installed with git (a downloaded zip, for example)."""
    g = config.ROOT / ".git"
    try:
        if g.is_file():                      # a worktree or submodule: .git points somewhere else
            g = (config.ROOT / g.read_text(encoding="utf-8").split(":", 1)[1].strip()).resolve()
        head = (g / "HEAD").read_text(encoding="utf-8").strip()
        if not head.startswith("ref:"):
            return head if re.fullmatch(r"[0-9a-f]{40}", head) else ""
        ref = head.split(":", 1)[1].strip()
        places = [g]
        if (g / "commondir").is_file():      # a worktree keeps its branches in the main repository's folder
            places.append((g / (g / "commondir").read_text(encoding="utf-8").strip()).resolve())
        for d in places:
            f = d / ref
            if f.is_file():
                return f.read_text(encoding="utf-8").strip()
            packed = d / "packed-refs"
            if packed.is_file():
                for line in packed.read_text(encoding="utf-8").splitlines():
                    parts = line.split()
                    if len(parts) == 2 and parts[1] == ref:
                        return parts[0]
    except (OSError, IndexError):
        pass
    return ""


RUNNING = current()       # the code in memory: what SuluClip is actually running until it is restarted


def _version() -> str:
    """The version number the setup file wrote, or "" for a copy that didn't come from one."""
    try:
        v = (config.ROOT / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return ""
    return v if re.fullmatch(r"\d+\.\d+\.\d+", v) else ""


VERSION = _version()


def _from_setup() -> bool:
    """Was this copy put here by SuluClip-Setup.exe (and is it still where the setup file puts it)?"""
    home = os.environ.get("LOCALAPPDATA") or ""
    return bool(os.name == "nt" and VERSION and not RUNNING and home and (config.ROOT / "Uninstall.exe").is_file()
                and os.path.normcase(str(config.ROOT)) == os.path.normcase(str((Path(home) / "SuluClip").resolve())))


SETUP = _from_setup()


def _newest_release():
    """(what is said about the newest version, its number), from the update page and the Releases page, whichever has the
    newer one. (None, ()) when neither has any; raises when neither could be asked."""
    best, number, answered, failed = None, (), False, None
    for url in ([FEED + "/latest.json"] if FEED else []) + [f"{API}/repos/{REPO}/releases/latest"]:
        try:
            r = httpx.get(url, timeout=20, follow_redirects=True, headers={"Accept": "application/vnd.github+json", **UA})
            if r.status_code == 404:         # a private repository, or none published yet
                continue
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            d = r.json()
            m = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", str(d.get("tag_name") or ""))
        except Exception as e:  # noqa: BLE001 - that one is having a moment: the other may still know
            failed = e
            continue
        answered = True
        if m and tuple(map(int, m.groups())) > number:
            best, number = d, tuple(map(int, m.groups()))
    _state["reached"] = answered
    if failed and not answered:
        raise failed
    return best, number


def _check_release():
    """The newest version there is, when it is newer than this one."""
    d, number = _newest_release()
    if not number or number <= tuple(map(int, VERSION.split("."))):
        return None
    a = next((x for x in d.get("assets") or [] if x.get("name") == SETUP_NAME), None) or {}
    sha = re.fullmatch(r"sha256:([0-9a-f]{64})", str(a.get("digest") or ""))
    _state["asset"] = {"url": str(a.get("browser_download_url") or ""), "sha": sha.group(1)} if sha else None
    lines = [re.sub(r"^[-*]\s+|\*\*", "", x.strip()) for x in str(d.get("body") or "").splitlines() if re.match(r"\s*[-*]\s", x)]
    return {"current": VERSION, "latest": ".".join(map(str, number)), "behind": None, "restart": False,
            "notes": [{"sha": "", "title": x[:140], "date": str(d.get("published_at") or "")[:10]} for x in lines[:20]],
            "url": f"https://github.com/{REPO}/releases/latest"}


def newest() -> str:
    """The commit the project is on right now, from the address git itself asks. "" if it cannot be told."""
    r = httpx.get(f"https://github.com/{REPO}.git/info/refs", params={"service": "git-upload-pack"}, headers=UA, timeout=15)
    if r.status_code != 200:
        return ""                            # a private repository, or GitHub is having a moment
    m = re.search(rb"([0-9a-f]{40}) refs/heads/" + re.escape(BRANCH).encode() + rb"[\x00\n]", r.content)
    return m.group(1).decode() if m else ""


def _what_changed(here: str):
    """(how many commits newer, their first lines, newest first), or None if GitHub's API will not say right now."""
    r = httpx.get(f"https://api.github.com/repos/{REPO}/compare/{here}...{BRANCH}", timeout=20,
                  headers={"Accept": "application/vnd.github+json", **UA})
    if r.status_code != 200:
        return None
    d = r.json()
    notes = []
    for c in reversed(d.get("commits") or []):
        msg = str((c.get("commit") or {}).get("message") or "").strip().splitlines()
        notes.append({"sha": str(c.get("sha") or "")[:7], "title": (msg[0] if msg else "")[:140],
                      "date": str(((c.get("commit") or {}).get("committer") or {}).get("date") or "")[:10]})
    return int(d.get("ahead_by") or 0), notes[:20]


def check(force: bool = False):
    """Look once. Returns what the dashboard should say, or None when this copy is up to date (or it cannot be told)."""
    if not ON:
        return None
    with _lock:
        now = time.time()
        if not force and now - _state["checked"] < (SETUP_EVERY if SETUP else EVERY):
            return _state["result"]
        _state["checked"] = now
        if SETUP:
            try:
                _state["result"] = _check_release()
            except Exception:  # noqa: BLE001 - offline: what was known stays
                _state["reached"] = False
            return _state["result"]
        here, on_disk = RUNNING, current()
        try:
            top = newest() if here else ""
        except Exception:  # noqa: BLE001 - offline: what was known stays, and it is asked again in a minute
            _state["reached"] = False
            return _state["result"]
        _state["reached"] = bool(top)
        if not top or top == here:
            _state.update(result=None, seen=top)
            return None
        if top != _state["seen"] or _state["notes"] is None:      # a commit not seen before: ask what it brought, once
            _state["seen"] = top
            try:
                _state["notes"] = _what_changed(here)
            except Exception:  # noqa: BLE001
                _state["notes"] = None
        got = _state["notes"]
        if got and got[0] == 0 or not got and _has(top):
            _state["result"] = None          # this copy has its own newer commits: nothing to fetch
            return None
        _state["result"] = {"current": here[:7], "latest": top[:7], "behind": got[0] if got else None,
                            "notes": got[1] if got else [], "url": f"https://github.com/{REPO}/commits/{BRANCH}",
                            # the new files are already in the folder (git pull was run): only a restart is left
                            "restart": on_disk == top}
        return _state["result"]


def _has(commit: str) -> bool:
    """Is that version already in this copy, under commits of its own (which GitHub knows nothing about)?"""
    try:
        return RUNNING == current() and subprocess.run(["git", "merge-base", "--is-ancestor", commit, "HEAD"], cwd=config.ROOT,
                                                       capture_output=True, timeout=30).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def latest():
    """For the pages: what the last look found. Never waits on GitHub."""
    return _state["result"] if ON else None


# ---------------------------------------------------------------- updating from the dashboard
_inst = {"doing": "", "error": "", "failed": ""}    # what the update is doing now, why the last one failed, and which one
_idle = lambda: True                                 # noqa: E731 - set by the server: is nothing recording or being made?
_inst_lock = threading.Lock()


def _settings_file():
    return config.DATA_DIR / "update.json"


def auto_on() -> bool:
    """What was chosen; until something is, on for a copy from the setup file and off for the others."""
    try:
        return bool(json.loads(_settings_file().read_text(encoding="utf-8")).get("auto"))
    except (OSError, ValueError, AttributeError):
        return SETUP


_worked = [0.0]           # when a page last said someone is working in it
AWAY = 180                # seconds without that before SuluClip updates by itself


def someone_working():
    """From the open pages: the mouse or keyboard was just used, or something isn't saved yet."""
    _worked[0] = time.time()


def _away() -> bool:
    return time.time() - _worked[0] > AWAY


def set_auto(on: bool):
    _settings_file().write_text(json.dumps({"auto": bool(on)}), encoding="utf-8")
    if on:
        threading.Thread(target=_act_now, daemon=True).start()      # an update already waiting is installed now


def _act_now():
    try:
        found = check(force=True)
        if found and not _inst["doing"] and can_install()[0]:
            install()
    except Exception:  # noqa: BLE001 - the once-a-minute check tries again
        pass


# ---- "SuluClip was updated": the version that last ran is remembered, so a new one is noticed however it got here
_updated = {}


def note_version(used_before: bool):
    """Called once at start. `used_before`: this copy already has someone's work, so no record means it was updated
    from a version that kept none."""
    now = RUNNING or (VERSION if SETUP else "")
    if not now:
        return
    f = config.DATA_DIR / "version.json"
    try:
        had = json.loads(f.read_text(encoding="utf-8"))
        had = had if isinstance(had, dict) else {}
    except (OSError, ValueError):
        had = {}
    if had.get("version") != now:
        # (the version that ran before is kept too, so "See what's new" can list what came in between)
        had = {"version": now, "updated": time.time() if had.get("version") or used_before else 0,
               "from": str(had.get("version") or "")}
        try:
            f.write_text(json.dumps(had), encoding="utf-8")
        except OSError:
            pass
    _updated.clear()
    if had.get("updated") and time.time() - had["updated"] < 7 * 86400:
        _updated.update(version=now[:7], at=had["updated"], since=str(had.get("from") or ""))


def updated():
    """The version this copy was updated to in the last week, and when ("since": the one before, for the page)."""
    if not _updated:
        return None
    return {**{k: (v[:7] if k == "since" else v) for k, v in _updated.items()}, "mine": _own()}


def _git(*args, timeout=300) -> str:
    r = subprocess.run(["git", *args], cwd=config.ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       timeout=timeout, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip()[-300:] or "git failed")
    return r.stdout.strip()


def _setup_link() -> str:
    """Where a Windows copy that can't update itself (from the ZIP) gets the setup file, or ""."""
    return f"{FEED}/{SETUP_NAME}" if FEED and os.name == "nt" and not SETUP and not RUNNING else ""


def can_install():
    """(can this copy update itself, and if not, why in plain words)."""
    if not ON:
        return False, "Update checks are switched off on this copy."
    if SETUP:
        if _state["result"] and not _state["asset"]:
            return False, "The new version has no fingerprint to check it against. Download it from the Releases page instead."
        return True, ""
    if Path("/.dockerenv").exists():
        return False, "This copy runs in Docker. Update it with: git pull && docker compose up -d --build"
    if not current() or not shutil.which("git"):
        return False, ("This copy can't update itself. Install SuluClip with the setup file once: from then on it updates by itself."
                       if _setup_link() else "This copy wasn't installed with git, so it can't update itself. Download the new version from GitHub.")
    try:
        if _git("rev-parse", "--abbrev-ref", "HEAD", timeout=30) != BRANCH:
            return False, f"This folder is on another branch than {BRANCH}, so it is left alone."
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return False, "git didn't answer in the SuluClip folder."
    return True, ""


STEPS = (("Getting ready", 8), ("Waiting", 12), ("Downloading", 30), ("Installing", 55), ("Checking", 75), ("Restarting", 90))


def state() -> dict:
    ok, why = can_install()
    return {"can": ok, "why": why, "auto": auto_on(), "doing": _inst["doing"], "error": _inst["error"],
            "percent": next((n for start, n in STEPS if _inst["doing"].startswith(start)), 0),
            "version": (RUNNING or VERSION)[:7], "mine": ok and not SETUP and _changed_by_hand(),
            "reached": _state["reached"], "setup": SETUP, "checked": _state["checked"], "get": _setup_link()}


def _changed_by_hand() -> bool:
    try:
        return bool(_git("status", "--porcelain", "--untracked-files=no", timeout=60))
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return False


def _starts_ok():
    """Does the new code at least load? Tried in a separate process with an empty, throwaway data folder."""
    with tempfile.TemporaryDirectory(prefix="pc-update-", ignore_cleanup_errors=True) as d:
        r = subprocess.run([sys.executable, "-c", "import studio.server"], cwd=config.ROOT, capture_output=True, text=True,
                           timeout=180, env={**os.environ, "SULUCLIP_DATA": d, "SULUCLIP_UPDATE_CHECK": "0", "DATABASE_URL": ""})
    if r.returncode != 0:
        raise RuntimeError("The new version did not start, so the one you had was kept.")


def _requirements(before: str):
    """Install what this version needs, if that is not what `before` needed."""
    if _git("diff", "--name-only", before, "--", "requirements.txt", timeout=60):
        _inst["doing"] = "Installing what it needs"
        r = subprocess.run([sys.executable, "-m", "pip", "install", "-r", "requirements.txt"], cwd=config.ROOT,
                           capture_output=True, text=True, timeout=1800)
        if r.returncode != 0:
            raise RuntimeError("Installing the requirements failed: " + (r.stderr or "").strip()[-200:])


def _names(*args) -> list:
    return [x for x in _git(*args, "-z", timeout=60).split("\0") if x]


def _in_way(base: str, target: str) -> list:
    """Files of someone's own that the new version would write over: the same name, a folder of theirs where a new
    file goes, or a file of theirs where a new folder goes."""
    up = lambda x: {x[:i] for i, ch in enumerate(x) if ch == "/"}      # noqa: E731 - the folders a file is in
    new = {x.lower() for x in _names("diff", "--name-only", "--no-renames", "--diff-filter=A", base, target)}
    taken = new.union(*(up(x) for x in new))
    return [x for x in _names("ls-files", "--others") if x.lower() in taken or up(x.lower()) & new]


def _save_mine(base: str, target: str):
    """Keep a copy of everything changed by hand. (the folder it is in, the whole as one git commit, own new files that
    are in the new version's way). Nothing in the SuluClip folder is touched yet."""
    try:
        snap = _git("-c", "user.name=SuluClip", "-c", "user.email=suluclip@localhost", "stash", "create") or _git("rev-parse", "HEAD")
        stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
        keep = config.DATA_DIR / "my-changes" / stamp
        keep.mkdir(parents=True)
        _git("update-ref", f"refs/suluclip/my-changes/{stamp}", snap)        # so git never cleans it away
        _git("diff", "--binary", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames",
             "--src-prefix=a/", "--dst-prefix=b/", f"--output={(keep / 'changes.patch').resolve()}", base, snap)
        in_way = _in_way(base, target)
        for name in in_way + _names("diff", "--name-only", "--no-renames", "--diff-filter=d", base, snap):
            src, to = config.ROOT / name, keep / "files" / name
            if src.is_file():
                to.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, to)
    except (RuntimeError, OSError, subprocess.SubprocessError) as e:
        raise RuntimeError("Your own changes to SuluClip's files couldn't be saved, so nothing was updated. " + str(e)[-160:])
    return keep, snap, in_way


def _download():
    """Fetch the new version and what it needs. Puts the old one back if anything fails. True when something changed."""
    old = _git("rev-parse", "HEAD", timeout=30)
    _inst["doing"] = "Downloading the new version"
    _git("fetch", "--quiet")
    target = _git("rev-parse", "@{u}", timeout=30)
    base = _git("merge-base", old, target, timeout=60)
    if base == target:
        return old != RUNNING                       # already downloaded earlier: only a restart is left
    dirty = _changed_by_hand()
    if not dirty and base == old and not _in_way(base, target):
        _git("merge", "--ff-only", "--quiet", target)
        try:
            _requirements(old)
            _inst["doing"] = "Checking the new version"
            _starts_ok()
        except Exception:
            _git("reset", "--keep", old)            # back to the version that works; keeps anything changed by hand
            raise
        _own_file().unlink(missing_ok=True)
        return True

    # ---- changed by hand: saved, the new version, then the changes back on top if they fit and SuluClip starts
    keep, snap, in_way = _save_mine(base, target)
    patch, kept = keep / "changes.patch", not in_way
    try:
        for name in in_way:
            (config.ROOT / name).unlink()
        _git("reset", "--hard", "--quiet", target)
        try:
            if patch.stat().st_size:
                _git("apply", "--3way", "--whitespace=nowarn", str(patch.resolve()))
            _requirements(snap)
            _inst["doing"] = "Checking the new version"
            _starts_ok()
        except Exception:  # noqa: BLE001 - they clash with the new version, or it can't start with them: without them
            kept = False
            _git("reset", "--hard", "--quiet", target)
            _requirements(snap)
            _inst["doing"] = "Checking the new version"
            _starts_ok()
        _git("reset", "--quiet")                    # their changes stay as plain edits, not half-made commits
    except Exception:
        _git("reset", "--hard", "--quiet", old)     # the new version itself doesn't work here: all as it was
        _git("read-tree", "-u", "--reset", snap)
        _git("reset", "--quiet")
        for name in in_way:
            (config.ROOT / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(keep / "files" / name, config.ROOT / name)
        raise
    try:
        _own_file().write_text(json.dumps({"version": target, "kept": kept, "folder": str(keep)}), encoding="utf-8")
    except OSError:
        pass
    return True


def _own_file():
    return config.DATA_DIR / "my-changes.json"


def _own():
    """What the last update did with files changed by hand: {"kept", "folder"}, or None."""
    try:
        d = json.loads(_own_file().read_text(encoding="utf-8"))
        return {"kept": bool(d["kept"]), "folder": str(d["folder"])} if d["version"] == RUNNING else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _restart():
    """Start SuluClip again, with the same Python, and end this one."""
    if config.env("SULUCLIP_AUTO_RELOAD") == "1":
        return                                      # it restarts itself when the files change
    args = [sys.executable, "-m", "studio.server"]
    env = {**os.environ, "SULUCLIP_RESTARTING": "1"}
    if os.name != "nt":
        os.chdir(config.ROOT)
        os.execve(sys.executable, args, env)
    import ctypes
    seen = bool(ctypes.windll.kernel32.GetConsoleWindow()) and bool(sys.stdout and sys.stdout.isatty())
    subprocess.Popen(args, cwd=config.ROOT, env=env,
                     creationflags=subprocess.CREATE_NEW_CONSOLE if seen else subprocess.CREATE_NO_WINDOW)
    os._exit(0)


def _fetch_setup(asset: dict, to: Path):
    """The new setup file, downloaded and checked: anything but the exact file the fingerprint was given for is refused."""
    if not (asset["url"].startswith("https://github.com/") or (FEED and asset["url"].startswith(FEED + "/")) or API != "https://api.github.com"):
        raise RuntimeError("The download isn't where SuluClip's updates are.")
    to.parent.mkdir(parents=True, exist_ok=True)
    sha, got = hashlib.sha256(), 0
    with httpx.stream("GET", asset["url"], timeout=60, follow_redirects=True, headers=UA) as r, to.open("wb") as f:
        r.raise_for_status()
        for part in r.iter_bytes(1 << 20):
            got += len(part)
            if got > 1 << 30:
                raise RuntimeError("The download is far too big to be SuluClip.")
            sha.update(part)
            f.write(part)
    if sha.hexdigest() != asset["sha"]:
        to.unlink(missing_ok=True)
        raise RuntimeError("The download wasn't the file it should be, so it was thrown away.")


def _install_setup():
    """Get the new setup file, then hand over to apply_update.py and end: files in use can't be replaced."""
    found, asset = _state["result"], _state["asset"]
    if not found or not asset:
        raise RuntimeError("There is no newer version right now.")
    _inst["doing"] = "Downloading the new version"
    to = config.DATA_DIR / "update" / SETUP_NAME
    _fetch_setup(asset, to)
    while not _idle():
        _inst["doing"] = "Waiting for recordings and videos to finish"
        time.sleep(10)
    _inst["doing"] = "Installing the new version"
    log = open(config.DATA_DIR / "update" / "update.log", "ab")      # noqa: SIM115 - handed over
    subprocess.Popen([sys.executable, "-m", "studio.apply_update", str(to), found["latest"], str(config.PORT), str(config.DATA_DIR)],
                     cwd=config.ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    time.sleep(3)                                    # long enough for the page to hear "Installing"
    os._exit(0)


def _last_failure():
    """An update that was put back: said on the page, and not tried again by itself."""
    f = config.DATA_DIR / "update" / "failed.json"
    try:
        d = json.loads(f.read_text(encoding="utf-8"))
        _inst.update(error=str(d.get("error") or "")[:300], failed=str(d.get("version") or ""))
        f.unlink()
    except (OSError, ValueError, AttributeError):
        pass


_other = {"version": "", "since": 0.0}


def _replaced() -> bool:
    """Was a newer (or older) SuluClip installed over this one while it runs? True once that has settled for a minute."""
    now = _version() if SETUP else ""
    if not now or now == VERSION:
        _other.update(version="", since=0.0)
        return False
    if now != _other["version"]:
        _other.update(version=now, since=time.time())
    return time.time() - _other["since"] >= 60


def _start_new():
    """End this one and start the version that is in the folder, with what it needs installed first."""
    log = open(config.DATA_DIR / "suluclip.log", "ab")               # noqa: SIM115 - handed over
    subprocess.Popen([sys.executable, "start.py", "--update"], cwd=config.ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                     env={**os.environ, "SULUCLIP_PORT": str(config.PORT), "SULUCLIP_RESTARTING": "1", "PYTHONIOENCODING": "utf-8"},
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    os._exit(0)


def install():
    """Update now. One at a time; waits for recordings and videos to finish before restarting."""
    if not _inst_lock.acquire(blocking=False):
        return
    target = (_state["result"] or {}).get("latest", "")
    try:
        _inst.update(error="", doing="Getting ready")
        ok, why = can_install()
        if not ok:
            raise RuntimeError(why)
        while not _idle():
            _inst["doing"] = "Waiting for recordings and videos to finish"
            time.sleep(15)
        if SETUP:
            _install_setup()
        if _download():
            _inst["doing"] = "Restarting SuluClip"
            while not _idle():
                time.sleep(10)
            time.sleep(2)
            _restart()
        _inst["doing"] = ""
    except Exception as e:  # noqa: BLE001
        _inst.update(doing="", error=str(e)[:300], failed=target)
    finally:
        _inst_lock.release()


def install_soon():
    _inst.update(error="", doing="Getting ready")
    threading.Thread(target=install, daemon=True).start()


def start(idle=None):
    """Look every minute, in the background, for as long as SuluClip runs; update by itself if the owner asked for that."""
    global _started, _idle
    if idle:
        _idle = idle
    if SETUP:
        _last_failure()
    if not ON or _started:
        return
    _started = True

    def loop():
        while True:
            try:
                if _replaced() and not _inst["doing"] and _idle() and _away():
                    _start_new()
                found = check()
                if found and auto_on() and found["latest"] != _inst["failed"] and not _inst["doing"] and _idle() and _away() and can_install()[0]:
                    install()
            except Exception:  # noqa: BLE001
                pass
            time.sleep(EVERY)
    threading.Thread(target=loop, daemon=True).start()


_stars = {"n": None, "at": 0.0}


def stars(fresh: bool = False) -> int | None:
    """How many people starred SuluClip on GitHub, for the Star button. Asked at most every 2 minutes, and only when
    the page shows the button (fresh: someone just went to star it, so every 12 seconds); None when GitHub can't be reached (the button then has no number)."""
    m = re.fullmatch(r"https://github\.com/([\w.\-]+/[\w.\-]+?)/?", config.REPO_URL)
    if m and time.time() - _stars["at"] > (12 if fresh else 120):
        _stars["at"] = time.time()
        try:
            r = httpx.get(f"https://api.github.com/repos/{m.group(1)}", timeout=6, headers=UA, follow_redirects=True)
            r.raise_for_status()
            _stars["n"] = int(r.json()["stargazers_count"])
        except Exception:  # noqa: BLE001 - no internet, or GitHub's hourly limit: keep the number we had
            pass
    return _stars["n"]
