"""SULU AI Engine: SuluClip's own AI, running on this computer. No key, no account, no cost per clip, and nothing said in a
video leaves the machine.

It is a language model (Qwen 3.5, Apache 2.0) run by llama.cpp (MIT). Both are downloaded once, each checked against its
fingerprint, into the "engine" folder inside SuluClip's data folder. From then on it works without the internet. SuluClip
starts it when a video needs it and stops it when it has had nothing to do for a while, so the graphics card is free again.

    python -m studio.engine setup [fast|balanced|quality]     get everything and see that it works
    python -m studio.engine repair                            check every file again, get the broken ones anew
    python -m studio.engine status | test | stop | on         on: open SuluClip in the background, with the engine started

Setup-SuluAI.bat, Start-SuluAI.bat, Stop-SuluAI.bat and Repair-SuluAI.bat run these. When SuluClip is open they ask it to do
the work, so there is never a second engine.

It only ever listens on this computer (127.0.0.1), on a port of its own, and only answers with the password made up for each
start, so no web page and no other program can use it.

Local only (on by default): SuluClip then uses nothing but this engine, whatever outside AI service was set up before. Those
settings and keys stay where they are (ai.json is never touched), and come back when Local only is switched off."""
import atexit
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

import httpx

from . import config

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
# a little behind everything else in line for the processor, so the computer stays usable while it thinks
GENTLE = getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)

BUILD = "b13024"
_LLAMA = f"https://github.com/ggml-org/llama.cpp/releases/download/{BUILD}/llama-{BUILD}-bin-"
# (address, SHA-256, size in MB). The Windows one uses the graphics card through its ordinary driver (Vulkan: NVIDIA, AMD and
# Intel alike) and has the processor version in it too.
RUNTIMES = {
    "win32": (_LLAMA + "win-vulkan-x64.zip", "7eca536aa65ffae82f83f9a5880ba1d72366c239e43fb3a99be3938e3adf591f", 37),
    "linux": (_LLAMA + "ubuntu-x64.tar.gz", "a0a13d30a81bd6ed7d801f11567c6768a4b91eed237ea513b6cebabbf3520a46", 23),
}
_HF = "https://huggingface.co/"
# One per mode.
MODELS = {
    "fast": {"id": "qwen3.5-2b", "label": "Qwen 3.5 2B", "file": "Qwen3.5-2B-Q4_K_M.gguf",
             "url": _HF + "unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf",
             "sha": "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223", "mb": 1280,
             "about": "About three times quicker, for English. It gets titles wrong in Punjabi and Hindi."},
    "balanced": {"id": "qwen3.5-4b", "label": "Qwen 3.5 4B", "file": "Qwen3.5-4B-Q4_K_M.gguf",
             "url": _HF + "unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf",
             "sha": "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4", "mb": 2740,
             "about": "The best choice for most laptops, and for Punjabi and Hindi."},
    "quality": {"id": "qwen3.5-9b", "label": "Qwen 3.5 9B", "file": "Qwen3.5-9B-Q4_K_M.gguf",
             "url": _HF + "unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf",
             "sha": "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8", "mb": 5680,
             "about": "The largest. Much slower on a 4 GB graphics card."},
}
LICENCE = "Apache 2.0"
MODES = tuple(MODELS)
CONTEXT = 16384             # how much it can look at in one go (tokens). A long stretch of Punjabi or Hindi takes about twice
                            # as many as the same stretch of English (measured: 660 against 330 a minute of talk)
IDLE = int(config.env("SULUCLIP_ENGINE_IDLE_MINUTES", "8")) * 60       # stopped after this long with nothing to do
WAIT = 60                   # seconds of silence from a download before giving up

_lock = threading.RLock()                 # starting and stopping
_job_lock = threading.Lock()              # one setup, repair or download at a time
_run = {"proc": None, "port": 0, "token": "", "model": "", "instead_of": "", "used": 0.0, "busy": 0, "wanted": False, "crashes": [], "error": "",
        "speed": 0.0, "read": 0.0, "answers": 0, "where": ""}
work = {"doing": "", "percent": 0, "error": "", "of": ""}                # what setup is doing now, for the page


# ---------------------------------------------------------------- where things are, and the choices made
def folder() -> Path:
    return config.DATA_DIR / "engine"


def _bin() -> Path:
    return folder() / "llama" / BUILD


def _server() -> Path:
    return _bin() / ("llama-server.exe" if os.name == "nt" else "llama-server")


def _model_file(mode: str) -> Path:
    return folder() / "models" / MODELS[mode]["file"]


def _settings_file() -> Path:
    return config.DATA_DIR / "engine.json"


_saved = {"at": None, "data": {}}


def settings() -> dict:
    f = _settings_file()
    try:
        at = f.stat().st_mtime_ns
    except OSError:
        at = 0
    if _saved["at"] != at:
        try:
            data = json.loads(f.read_text(encoding="utf-8")) if at else {}
        except (OSError, ValueError):
            data = {}
        _saved.update(at=at, data=data if isinstance(data, dict) else {})
    return _saved["data"]


def save_settings(**kw) -> dict:
    with _lock:
        data = {**settings(), **kw}
        f = _settings_file()
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
        tmp.replace(f)
        _saved["at"] = None
        return data


def local_only() -> bool:
    """Is SuluClip to use this engine and nothing else? On until it is switched off on the AI page, also where an outside
    service was set up before. SULUCLIP_LOCAL_ONLY=1 or 0 in .env decides it for good."""
    forced = config.env("SULUCLIP_LOCAL_ONLY", "")
    if forced in ("0", "1"):
        return forced == "1"
    return settings().get("local_only", True) is not False


def mode() -> str:
    m = settings().get("mode")
    return m if m in MODELS else "balanced"


def model_id() -> str:
    return MODELS[mode()]["id"]


def supported() -> bool:
    import platform
    return sys.platform in RUNTIMES and platform.machine().lower() in ("amd64", "x86_64")


def _whole(f: Path, sha: str) -> bool:
    """Is this file here, and was it checked? The check of a file of gigabytes is done once and written down beside it."""
    try:
        note = json.loads(f.with_name(f.name + ".ok").read_text(encoding="utf-8"))
        return f.stat().st_size == note["size"] and note["sha"] == sha
    except (OSError, ValueError, KeyError):
        return False


def _note(f: Path, sha: str):
    f.with_name(f.name + ".ok").write_text(json.dumps({"size": f.stat().st_size, "sha": sha}), encoding="utf-8")


def runtime_ready() -> bool:
    return supported() and _server().is_file() and _whole(_server(), RUNTIMES[sys.platform][1])


def model_ready(m: str = "") -> bool:
    m = m or mode()
    return _whole(_model_file(m), MODELS[m]["sha"])


def installed() -> bool:
    """Ready to be started: the program and the model for the mode in use, or for another mode that is here."""
    return runtime_ready() and bool(_usable_mode())


def _usable_mode() -> str:
    """The mode to run: the one chosen, or (its model isn't here yet) the best one that is."""
    if model_ready():
        return mode()
    return next((m for m in ("balanced", "fast", "quality") if model_ready(m)), "")


# ---------------------------------------------------------------- getting it
class Stopped(Exception):
    """The download was stopped from the page. What is here stays, and goes on from there the next time."""


_stop_asked = threading.Event()


def _download(url: str, to: Path, sha: str, name: str):
    """Fetch a file, going on where an earlier try stopped, and accept it only with the right fingerprint."""
    from .fetch_model import _ssl_context
    to.parent.mkdir(parents=True, exist_ok=True)
    part = to.with_name(to.name + ".part")
    for attempt in range(5):
        have = part.stat().st_size if part.is_file() else 0
        req = urllib.request.Request(url, headers={"User-Agent": "SuluClip", **({"Range": f"bytes={have}-"} if have else {})})
        try:
            with urllib.request.urlopen(req, timeout=WAIT, context=_ssl_context()) as r:
                goes_on = have and r.status == 206
                total = int(r.headers.get("Content-Length") or 0) + (have if goes_on else 0)
                got = have if goes_on else 0
                free = shutil.disk_usage(to.parent).free
                if total and total - got > free - (1 << 30):
                    raise RuntimeError(f"There isn't enough room on this drive: {name} needs {(total - got) / 1e9:.1f} GB, and "
                                       f"{free / 1e9:.1f} GB is free.")
                with open(part, "ab" if goes_on else "wb") as f:
                    while chunk := r.read(1 << 20):
                        if _stop_asked.is_set():
                            raise Stopped()
                        f.write(chunk)
                        got += len(chunk)
                        if total:
                            work["percent"] = min(99, got * 100 // total)
            break
        except urllib.error.HTTPError as e:
            if e.code == 416:                    # asked past its end: it is already whole
                break
            if e.code < 500 or attempt == 4:
                raise RuntimeError(f"{name} couldn't be downloaded (HTTP {e.code}).") from e
        except (OSError, TimeoutError) as e:
            if attempt == 4:
                raise RuntimeError(f"{name} couldn't be downloaded. Check the internet connection, then try again: it goes on "
                                   "where it stopped.") from e
        time.sleep(3 * (attempt + 1))
    work.update(doing=f"Checking {name}")
    if _sha(part) != sha:
        part.unlink(missing_ok=True)
        raise RuntimeError(f"{name} was downloaded, but it isn't the file it should be, so it was thrown away. Try again.")
    part.replace(to)
    _note(to, sha)


def _sha(f: Path) -> str:
    h = hashlib.sha256()
    with open(f, "rb") as r:
        while chunk := r.read(1 << 22):
            h.update(chunk)
    return h.hexdigest()


def _get_runtime():
    url, sha, mb = RUNTIMES[sys.platform]
    work.update(doing="Getting the engine", percent=0, of=f"{mb} MB")
    pack = folder() / "llama" / url.rsplit("/", 1)[1]
    _download(url, pack, sha, "The engine")
    into, out = folder() / "llama" / "unpacking", _bin()
    shutil.rmtree(into, ignore_errors=True)
    into.mkdir(parents=True)
    if pack.suffix == ".zip":
        with zipfile.ZipFile(pack) as z:
            for i in z.infolist():
                if not i.filename.startswith(("/", "..")) and ".." not in Path(i.filename).parts:
                    z.extract(i, into)
    else:
        with tarfile.open(pack) as t:
            t.extractall(into, filter="data")
    inner = next((p.parent for p in into.rglob(_server().name)), None)
    if not inner:
        raise RuntimeError("The engine's download didn't hold the engine.")
    shutil.rmtree(out, ignore_errors=True)
    shutil.move(str(inner), out)
    shutil.rmtree(into, ignore_errors=True)
    pack.unlink(missing_ok=True)
    pack.with_name(pack.name + ".ok").unlink(missing_ok=True)
    _note(_server(), sha)


def _get_model(m: str):
    d = MODELS[m]
    work.update(doing=f"Getting {d['label']}", percent=0, of=f"{d['mb'] / 1000:.1f} GB")
    _download(d["url"], _model_file(m), d["sha"], d["label"])


def setup(m: str = "", fresh: bool = False) -> None:
    """Everything the engine needs for this mode, then a test. Safe to run again: what is here and whole is left alone.
    `fresh` (repair): every file is read and checked again first."""
    m = m if m in MODELS else mode()
    if not supported():
        raise RuntimeError("SULU AI Engine needs 64-bit Windows (or Linux) on an Intel or AMD processor.")
    if not _job_lock.acquire(blocking=False):
        raise RuntimeError("Setup is already running.")
    try:
        _stop_asked.clear()
        work.update(doing="Getting ready", percent=0, error="", of="")
        if fresh:
            stop()
            for f in [_server(), *(_model_file(x) for x in MODELS)]:
                want = RUNTIMES[sys.platform][1] if f == _server() else next(d["sha"] for d in MODELS.values() if d["file"] == f.name)
                if f == _server():
                    f.with_name(f.name + ".ok").unlink(missing_ok=True)      # small: simply fetched again
                elif f.is_file():
                    work.update(doing=f"Checking {f.name}", percent=0)
                    if _sha(f) == want:
                        _note(f, want)
                    else:
                        f.unlink()
                        f.with_name(f.name + ".ok").unlink(missing_ok=True)
        if not runtime_ready():
            stop()
            _get_runtime()
        if not model_ready(m):
            _get_model(m)
        if m != mode() or "mode" not in settings():
            save_settings(mode=m)
        work.update(doing="Trying it on this computer", percent=99, of="")
        choose_hardware(again=fresh)
        work.update(doing="", percent=100)
    except Stopped:
        work.update(doing="", error="Stopped. Press Set up to go on where it was.")
    except Exception as e:  # noqa: BLE001 - said on the page, and by whoever called
        work.update(doing="", error=str(e)[:300])
        raise
    finally:
        _job_lock.release()


def setup_soon(m: str = "", fresh: bool = False) -> None:
    if _job_lock.locked():
        return
    work.update(doing="Getting ready", percent=0, error="", of="")

    def go():
        try:
            setup(m, fresh)
        except Exception:  # noqa: BLE001 - kept in work["error"]
            pass
    threading.Thread(target=go, daemon=True, name="engine-setup").start()


def stop_setup():
    _stop_asked.set()


def remove_model(m: str) -> None:
    if m not in MODELS:
        raise ValueError("There is no such model.")
    if work["doing"]:
        raise RuntimeError("Wait until setup is done.")
    if _run["model"] == m:
        if _run["busy"]:
            raise RuntimeError("That model is working on a video right now.")
        stop()
    f = _model_file(m)
    for x in (f, f.with_name(f.name + ".ok"), f.with_name(f.name + ".part")):
        x.unlink(missing_ok=True)


# ---------------------------------------------------------------- running it
def _alive() -> bool:
    p = _run["proc"]
    return p is not None and p.poll() is None


def running() -> bool:
    """Is it up and answering right now?"""
    return _alive() and _answers()


def start_soon() -> None:
    """Start it without waiting (a live recording must not be held up)."""
    if not _alive():
        threading.Thread(target=_quietly, args=(start,), daemon=True, name="engine-start").start()


def _quietly(f):
    try:
        f()
    except Exception as e:  # noqa: BLE001 - said on the page
        _run["error"] = str(e)[:300]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _threads() -> int:
    """Half of what Windows counts: the real cores. More doesn't make it faster, and leaves nothing for anything else."""
    return max(2, (os.cpu_count() or 4) // 2)


def _command(m: str, port: int, token_file: Path, gpu: bool) -> list:
    return [str(_server()), "-m", str(_model_file(m)), "--host", "127.0.0.1", "--port", str(port), "--api-key-file", str(token_file),
            "-c", str(CONTEXT), "-np", "1", "-t", str(_threads()), "-tb", str(_threads()), "--jinja", "--reasoning", "off", "--no-ui",
            "--cache-ram", "0", "--offline", "--log-file", str(folder() / "engine.log"),
            # on the graphics card as much of the model as fits with room left for the screen and the video encoder
            *(["--fit", "on", "--fit-target", "600"] if gpu else ["--device", "none", "-ngl", "0"])]


LEAVE = 2.0                  # gigabytes of memory that stay free for Windows and everything else


def memory_needed(m: str, gpu: bool) -> float:
    """Gigabytes of ordinary memory a model takes, as measured: on the processor 1.6 times its file (it is laid out anew to
    be quicker), with the graphics card about its file."""
    return MODELS[m]["mb"] / 1000 * (1.15 if gpu else 1.6)


def that_fits(m: str) -> str:
    """This mode, or a lighter one that is here, whichever leaves the computer room to work. A computer without any memory
    left stands still, and takes everything open with it."""
    from . import load
    n = load.numbers()
    if not n["ram_total"]:
        return m
    free = n["ram_total"] - n["ram_used"]
    for x in [k for k in ("quality", "balanced", "fast") if k == m or MODELS[k]["mb"] < MODELS[m]["mb"]]:
        if (x == m or model_ready(x)) and memory_needed(x, uses_gpu(x)) + LEAVE <= free:
            return x
    raise RuntimeError(f"There isn't enough free memory for {MODELS[m]['label']}: it needs about {memory_needed(m, uses_gpu(m)) + LEAVE:.0f} GB, and "
                       f"{free:.0f} GB is free. Close some programs, or choose a lighter mode on the AI page.")


def start(m: str = "", gpu: bool | None = None) -> None:
    """Start it if it isn't running (or runs another model), and wait until it answers."""
    with _lock:
        m = m or _usable_mode()
        if not m or not runtime_ready():
            raise RuntimeError("SULU AI Engine isn't set up yet. Open the AI page and press Set up.")
        if _alive() and gpu is None and m in (_run["model"], _run["instead_of"]) and _answers():
            return
        stop(wanted=True)
        asked, m = m, that_fits(m) if gpu is None else m
        _run["instead_of"] = asked if asked != m else ""
        gpu = uses_gpu(m) if gpu is None else gpu
        folder().mkdir(parents=True, exist_ok=True)
        if clear_leftover():
            time.sleep(1)                        # its memory is given back
        port, token = _free_port(), secrets.token_urlsafe(24)
        tf = folder() / "token"
        tf.write_text(token, encoding="utf-8")
        try:
            os.chmod(tf, 0o600)
        except OSError:
            pass
        log = folder() / "engine.log"
        if log.is_file() and log.stat().st_size > 5_000_000:
            log.unlink(missing_ok=True)
        env = {**os.environ, **({"LD_LIBRARY_PATH": str(_bin())} if os.name != "nt" else {})}
        _run.update(proc=subprocess.Popen(_command(m, port, tf, gpu), cwd=_bin(), env=env, stdin=subprocess.DEVNULL,
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW | GENTLE),
                    port=port, token=token, model=m, used=time.time(), wanted=True, where="gpu" if gpu else "cpu", error="")
        try:
            _tie(_run["proc"])
        except Exception:  # noqa: BLE001 - then the next start clears it
            pass
        (folder() / "pid").write_text(str(_run["proc"].pid), encoding="utf-8")
        until = time.time() + 240            # the first time, gigabytes are read from the disk
        while time.time() < until:
            if not _alive():
                break
            if _answers():
                return
            time.sleep(0.4)
        why = _last_words()
        stop()
        _run["error"] = why
        raise RuntimeError(f"SULU AI Engine didn't start. {why}")


def _answers() -> bool:
    try:
        return httpx.get(f"http://127.0.0.1:{_run['port']}/health", timeout=3, trust_env=False).status_code == 200
    except httpx.HTTPError:
        return False


def _last_words() -> str:
    """Why it ended, from its own log, in words that help."""
    try:
        text = (folder() / "engine.log").read_text(encoding="utf-8", errors="replace")[-6000:]
    except OSError:
        text = ""
    low = text.lower()
    if "out of memory" in low or "failed to allocate" in low or "erroroutofdevicememory" in low:
        return "There wasn't enough memory for this model. Close other programs, or choose a lighter mode."
    lines = [x.strip() for x in text.splitlines() if re.search(r"\berror\b|failed|unable", x, re.I)]
    return re.sub(r"[A-Za-z]:\\\S+|/\S+/", "", lines[-1])[:200] if lines else "Press Repair on the AI page."


def stop(wanted: bool = False) -> None:
    with _lock:
        p = _run["proc"]
        _run.update(proc=None, port=0, token="", model="", wanted=wanted, where="")
        if p and p.poll() is None:
            p.terminate()
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
        if p:
            (folder() / "pid").unlink(missing_ok=True)


atexit.register(stop)
_job = None


def _tie(p) -> None:
    """Windows: the engine ends the moment SuluClip does, also when SuluClip is closed by force or replaced by an update.
    (A "job": Windows closes it, and everything in it, when the process that holds it is gone.)"""
    global _job
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes as w

    class Basic(ctypes.Structure):
        _fields_ = [("a", ctypes.c_int64), ("b", ctypes.c_int64), ("flags", w.DWORD), ("c", ctypes.c_size_t), ("d", ctypes.c_size_t),
                    ("e", w.DWORD), ("f", ctypes.c_size_t), ("g", w.DWORD), ("h", w.DWORD)]

    class Limits(ctypes.Structure):
        _fields_ = [("basic", Basic), ("io", ctypes.c_uint64 * 6), ("i", ctypes.c_size_t), ("j", ctypes.c_size_t),
                    ("k", ctypes.c_size_t), ("l", ctypes.c_size_t)]
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = w.HANDLE
    k.CreateJobObjectW.argtypes = [ctypes.c_void_p, w.LPCWSTR]
    k.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
    k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    if _job is None:
        _job = k.CreateJobObjectW(None, None)
        lim = Limits()
        lim.basic.flags = 0x2000                 # KILL_ON_JOB_CLOSE
        k.SetInformationJobObject(_job, 9, ctypes.byref(lim), ctypes.sizeof(lim))
    k.AssignProcessToJobObject(_job, int(p._handle))


def _program_of(pid: int) -> str:
    """The program file a process runs, or "" when there is no such process."""
    try:
        if os.name != "nt":
            return os.readlink(f"/proc/{pid}/exe")
        import ctypes
        from ctypes import wintypes as w
        k = ctypes.WinDLL("kernel32")
        k.OpenProcess.restype = w.HANDLE
        h = k.OpenProcess(0x1000, False, pid)    # may only ask about it
        if not h:
            return ""
        try:
            buf, n = ctypes.create_unicode_buffer(1024), w.DWORD(1024)
            k.QueryFullProcessImageNameW(w.HANDLE(h), 0, buf, ctypes.byref(n))
            return buf.value
        finally:
            k.CloseHandle(w.HANDLE(h))
    except (OSError, ValueError):
        return ""


def clear_leftover() -> bool:
    """An engine of this very folder that an earlier SuluClip left running: ended. Any other program with that number is
    left alone."""
    f = folder() / "pid"
    try:
        pid = int(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    f.unlink(missing_ok=True)
    mine = _run["proc"]
    if mine is not None and mine.pid == pid:
        return False
    prog = _program_of(pid)
    if not prog or os.path.normcase(os.path.realpath(prog)) != os.path.normcase(os.path.realpath(_server())):
        return False
    try:
        os.kill(pid, 15)
    except OSError:
        return False
    return True


def restart() -> None:
    stop()
    _run["crashes"].clear()
    start()


def address() -> str:
    return f"http://127.0.0.1:{_run['port'] or 9}/v1"


def token() -> str:
    return _run["token"]


_measure = threading.RLock()              # held while the speeds are measured: questions wait for that, and it for them


def measured(m: str = "") -> dict:
    """What was measured for this mode's model on this computer, or {}."""
    b = (settings().get("benches") or {}).get(MODELS[m or mode()]["id"]) or {}
    return b if b.get("way") == WAY and b.get("build") == BUILD else {}


def uses_gpu(m: str = "") -> bool:
    return measured(m).get("use", True) is not False


def hour_minutes(m: str = "") -> int | None:
    """About how many minutes the engine needs to find the clips in an hour of video, from what was measured here."""
    b = measured(m)
    way = b.get("gpu" if b.get("use") else "cpu") if b else None
    if not way or not way.get("ok"):
        return None
    return max(1, round((30000 / max(way["read"], 0.1) + 10 * USUAL_OUT / max(way["speed"], 0.1)) / 60))


def _keep(m: str, **kw) -> dict:
    b = {**measured(m), **kw, "way": WAY, "build": BUILD}
    save_settings(benches={**(settings().get("benches") or {}), MODELS[m]["id"]: b})
    return b


class using:
    """While SuluClip asks it something: started if it isn't running, and not stopped for being idle. One that ended by
    itself in the middle (a crash) is started again; three times in ten minutes is enough, then it says why."""
    def __enter__(self):
        with _measure:
            pass
        now = time.time()
        if _run["wanted"] and not _alive() and _run["proc"] is not None:
            _run["crashes"] = [t for t in _run["crashes"] if now - t < 600] + [now]
            if len(_run["crashes"]) > 3:
                raise RuntimeError(f"SULU AI Engine keeps stopping. {_last_words()}")
            m = _usable_mode()
            if len(_run["crashes"]) == 2 and m and uses_gpu(m):
                _keep(m, use=False, why="It stopped twice on the graphics card, so it uses the processor now.")
        start()
        with _lock:
            _run["busy"] += 1
        _watch()
        return self

    def __exit__(self, *a):
        with _lock:
            _run.update(busy=max(0, _run["busy"] - 1), used=time.time())
        return False


_watching = threading.Event()


def _watch():
    """One small thread: stops an engine that has had nothing to do for a while, so its memory is free again."""
    if _watching.is_set():
        return
    _watching.set()

    def loop():
        while True:
            time.sleep(15)
            with _lock:
                if _alive() and not _run["busy"] and time.time() - _run["used"] > IDLE:
                    stop()
    threading.Thread(target=loop, daemon=True, name="engine-idle").start()


def note_timings(t: dict) -> None:
    """How fast it read and wrote, as llama.cpp says in each answer."""
    try:
        if t.get("predicted_n", 0) >= 8:
            _run["speed"] = round(float(t["predicted_per_second"]), 1)
        if t.get("prompt_n", 0) >= 50:
            _run["read"] = round(float(t["prompt_per_second"]), 1)
        _run["answers"] += 1
    except (KeyError, TypeError, ValueError):
        pass


# ---------------------------------------------------------------- does it work here, and on what
_CHECK = ("Three friends play a game. Ann won 5 rounds, Bob won 9 rounds and Cat won 2 rounds. Who won the most rounds, and how "
          "many? Then write one sentence of about 40 words that congratulates the winner.")
_CHECK_SHAPE = {"type": "object", "properties": {"winner": {"type": "string"}, "rounds": {"type": "integer"}, "text": {"type": "string"}},
                "required": ["winner", "rounds", "text"]}


def ask_raw(prompt: str, schema: dict, timeout: float = 600, temperature: float = 0.0, room: int = 400) -> tuple:
    """One question straight to the engine: (the parsed answer, its timings)."""
    with using():
        r = httpx.post(address() + "/chat/completions", timeout=timeout, trust_env=False, headers={"Authorization": f"Bearer {token()}"}, json={
            "model": model_id(), "messages": [{"role": "user", "content": prompt}], "temperature": temperature, "max_tokens": room,
            "chat_template_kwargs": {"enable_thinking": False},
            "response_format": {"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": schema}}})
        r.raise_for_status()
        d = r.json()
        note_timings(d.get("timings") or {})
        return json.loads(d["choices"][0]["message"]["content"]), d.get("timings") or {}


# Finding clips is mostly reading: a question holds about this much, the answer about that much. How long that takes decides
# between the graphics card and the processor, not how fast it writes (a card that holds half of the model can write a little
# faster and read much slower, as a GTX 1650 does with the 9B model).
USUAL_IN, USUAL_OUT = 4000, 250
WAY = 2                      # how it is measured: a new number has every computer measure again
_PADDING = "They also talk about the map, the weather, what to eat tonight and which way to walk. Nothing of it matters here. "


def usual_seconds(read: float, write: float) -> float:
    return USUAL_IN / max(read, 0.1) + USUAL_OUT / max(write, 0.1)


def _try(gpu: bool) -> dict:
    """Start it this way and ask something with a known answer, after a long text to read: a card or driver that computes
    nonsense is found out here, and the speeds are those of real work."""
    from . import load
    try:
        stop()
        n, m = load.numbers(), _usable_mode()
        if n["ram_total"] and m and memory_needed(m, gpu) + 1 > n["ram_total"] - n["ram_used"]:
            return {"ok": False, "speed": 0.0, "read": 0.0, "usual": 0, "why": "There wasn't enough free memory for it. Close some programs, then press Repair."}
        start(gpu=gpu)
        began = time.time()
        out, t = ask_raw(_PADDING * 55 + _CHECK, _CHECK_SHAPE)
        ok = str(out.get("winner", "")).strip().lower().startswith("bob") and out.get("rounds") == 9
        return {"ok": ok, "speed": round(float(t.get("predicted_per_second") or 0), 1), "read": round(float(t.get("prompt_per_second") or 0), 1),
                "usual": round(usual_seconds(float(t.get("prompt_per_second") or 0), float(t.get("predicted_per_second") or 0))),
                "seconds": round(time.time() - began, 1), "vram": (gpu_now() or {}).get("used"), "why": "" if ok else "It answered nonsense."}
    except Exception as e:  # noqa: BLE001 - this way doesn't work here
        return {"ok": False, "speed": 0.0, "read": 0.0, "why": str(e)[:200]}


def choose_hardware(again: bool = True, m: str = "") -> dict:
    """Measured, not guessed: the graphics card if it answers right and does a usual question sooner than the processor."""
    m = m or _usable_mode()
    if not again and measured(m):
        start()
        return measured(m)
    with _measure:
        until = time.time() + 1800
        while _run["busy"] and time.time() < until:           # a question that was asked before: finished first
            time.sleep(1)
        card = _try(True)
        chip = _try(False)
        if not card["ok"] and not chip["ok"]:
            stop()
            raise RuntimeError(f"The engine was installed but doesn't work here. {chip['why'] or card['why']}")
        use = card["ok"] and (not chip["ok"] or card["usual"] <= chip["usual"])
        got = _keep(m, use=use, gpu=card, cpu=chip, at=time.time(), why="" if use else card["why"] or "It reads faster than the graphics card here")
        stop()
        start()
        return got


def measure_soon(wait: float = 20) -> None:
    """After an update that measures in a new way, or a change of mode: measured once in the background."""
    if not installed() or measured(_usable_mode()) or _job_lock.locked():
        return

    def go():
        time.sleep(wait)
        if not _job_lock.acquire(blocking=False):
            return
        try:
            work.update(doing="Trying it on this computer", percent=99, error="", of="")
            choose_hardware(again=False)
            work.update(doing="", percent=100)
        except Exception as e:  # noqa: BLE001 - said on the page
            work.update(doing="", error=str(e)[:300])
        finally:
            _job_lock.release()
    threading.Thread(target=go, daemon=True, name="engine-measure").start()


# ---------------------------------------------------------------- real numbers for the page
_gpu = {"at": 0.0, "got": None}


def gpu_now() -> dict | None:
    """The NVIDIA card's own numbers, from the tool its driver brings: at most once every two seconds. None without one."""
    if time.time() - _gpu["at"] < 2:
        return _gpu["got"]
    _gpu["at"] = time.time()
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,driver_version",
                            "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5, creationflags=NO_WINDOW)
        name, use, used, total, temp, driver = [x.strip() for x in r.stdout.strip().splitlines()[0].split(",")][:6]
        num = lambda x: float(x) if re.fullmatch(r"[\d.]+", x) else None                     # noqa: E731 - "[N/A]" on some cards
        _gpu["got"] = {"name": name, "use": num(use), "used": num(used), "total": num(total), "temp": num(temp), "driver": driver}
    except (OSError, IndexError, ValueError, subprocess.SubprocessError):
        _gpu["got"] = None
    return _gpu["got"]


def _size(d: Path) -> int:
    try:
        return sum(f.stat().st_size for f in d.rglob("*") if f.is_file())
    except OSError:
        return 0


def status() -> dict:
    """Everything the engine's part of the AI page shows. Every number is measured; what can't be read is None."""
    from . import load, shortcut
    m, running = mode(), _alive()
    disk = shutil.disk_usage(config.DATA_DIR)
    return {"supported": supported(), "local_only": local_only(), "installed": installed(), "running": running,
            "busy": _run["busy"] > 0, "mode": m, "using": _run["model"] if running else "", "where": _run["where"],
            "gpu_on": uses_gpu(), "why": measured().get("why") or "", "hour": hour_minutes(),
            "lighter": MODELS[_run["model"]]["label"] if running and _run["instead_of"] and _run["model"] else "", "error": _run["error"],
            "setup": dict(work), "build": BUILD, "speed": _run["speed"], "read": _run["read"], "answers": _run["answers"],
            "autostart": shortcut.autostart(), "bench": measured() or None, "idle_minutes": IDLE // 60,
            "modes": [{"mode": k, "model": d["label"], "mb": d["mb"], "ready": model_ready(k), "licence": LICENCE, "about": d["about"]}
                      for k, d in MODELS.items()],
            "machine": {"cpu": round(load.numbers()["cpu"]), "ram_used": load.numbers()["ram_used"], "ram_total": load.numbers()["ram_total"],
                        "gpu": gpu_now(), "disk_free": round(disk.free / 1e9, 1), "disk_total": round(disk.total / 1e9, 1),
                        "engine_gb": round(_size(folder()) / 1e9, 2)}}


def _app(what: str = "", body: dict | None = None) -> dict | None:
    """Ask the SuluClip that is open: its engine's status after it. None when none is open."""
    from .launch import _key
    at = f"http://127.0.0.1:{config.PORT}"
    who = {"Origin": at, "X-SuluClip-Local": _key()}
    try:
        if httpx.get(at + "/healthz", timeout=3, trust_env=False).status_code != 200:
            return None
        r = httpx.post(f"{at}/api/engine/{what}", json=body or {}, headers=who, timeout=300, trust_env=False) if what else \
            httpx.get(at + "/api/engine", headers=who, timeout=30, trust_env=False)
    except httpx.HTTPError:
        return None
    if r.status_code in (401, 404):
        raise RuntimeError("SuluClip is open and asks for a sign-in, so do this on its AI page.")
    if r.status_code != 200:
        raise RuntimeError(r.json().get("detail") or "SuluClip couldn't do that.")
    return r.json()


def look_around() -> list:
    """What this computer has of what SuluClip and the engine need: (what, is it fine, in words)."""
    import platform

    from . import load, tools
    n, g, disk = load.numbers(), gpu_now(), shutil.disk_usage(config.DATA_DIR)
    need = (sum(d["mb"] for k, d in MODELS.items() if k == mode() and not model_ready(k)) + 200) / 1000
    return [("Python", (3, 11) <= sys.version_info[:2] <= (3, 13), platform.python_version()),
            ("Processor", supported(), f"{os.cpu_count()} threads"),
            ("Memory", not n["ram_total"] or n["ram_total"] >= 7, f"{n['ram_total']} GB, {n['ram_used']} GB in use"),
            ("Graphics card", True, f"{g['name']}, {(g['total'] or 0) / 1024:.0f} GB, driver {g['driver']}" if g else "no NVIDIA card or driver found (the processor is used, or another card)"),
            ("ffmpeg", not tools.missing(), "found" if not tools.missing() else "missing. " + tools.HELP),
            ("Free space", disk.free / 1e9 > need + 1, f"{disk.free / 1e9:.0f} GB free, about {need:.1f} GB to download")]


def _follow() -> int:
    """Show the setup that SuluClip is doing, until it ends."""
    last = ""
    while True:
        s = _app()
        if s is None:
            print("  SuluClip was closed. Run this again to go on.")
            return 1
        w = s["setup"]
        line = f"  {w['doing']}" + (f" ({w['of']}): {w['percent']}%" if w["of"] else "")
        if not w["doing"]:
            print(f"  {w['error']}" if w["error"] else f"  SULU AI Engine works. Mode: {s['mode']}, on the {'graphics card' if s['gpu_on'] else 'processor'}.")
            return int(bool(w["error"]))
        if line != last:
            print(line, flush=True)
            last = line
        time.sleep(1)


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    what = argv[0] if argv else "status"
    try:
        if what in ("setup", "repair"):
            for name, fine, words in look_around():
                print(f"  {'ok ' if fine else '!! '} {name}: {words}")
            print()
            if _app(what, {"mode": argv[1] if len(argv) > 1 else ""}):
                return _follow()
        elif what == "stop" and _app("stop"):
            print("  Stopped. Its memory is free again. It starts by itself when a video needs it.")
            return 0
        elif what == "on":
            from . import launch
            if _app() is None:
                launch._start(config.PORT)
                until = time.time() + 120
                while _app() is None and time.time() < until:
                    time.sleep(1)
            s = _app("start")
            print("  SuluClip and SULU AI Engine are running." if s else f"  SuluClip didn't start. See {config.DATA_DIR / 'suluclip.log'}")
            return 0 if s else 1
    except RuntimeError as e:
        print(f"  {e}")
        return 1
    if what in ("setup", "repair"):
        done = threading.Event()

        def show():
            last = ""
            while not done.wait(1):
                line = f"  {work['doing']}" + (f" ({work['of']}): {work['percent']}%" if work["of"] else "")
                if work["doing"] and line != last:
                    print(line, flush=True)
                    last = line
        threading.Thread(target=show, daemon=True).start()
        try:
            setup(argv[1] if len(argv) > 1 else "", fresh=what == "repair")
        except RuntimeError as e:
            print(f"\n  {e}")
            return 1
        finally:
            done.set()
        b = measured()
        print(f"\n  SULU AI Engine works. Mode: {mode()} ({MODELS[mode()]['label']}), on the {'graphics card' if uses_gpu() else 'processor'}.")
        for k, name in (("gpu", "Graphics card"), ("cpu", "Processor")):
            if b.get(k):
                print(f"  {name}: reads {b[k]['read']} and writes {b[k]['speed']} tokens a second, about {b[k]['usual']} s for a usual question" if b[k]["ok"] else f"  {name}: not used. {b[k]['why']}")
        stop()
        return 0
    if what == "test":
        out, t = ask_raw(_CHECK, _CHECK_SHAPE)
        print(out, {k: round(v, 1) for k, v in t.items() if isinstance(v, (int, float))})
        stop()
        return 0
    if what == "stop":
        print("  Stopped." if clear_leftover() else "  It wasn't running.")
        return 0
    s = status()
    print(json.dumps({k: s[k] for k in ("supported", "installed", "local_only", "mode", "gpu_on", "why", "machine")}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
