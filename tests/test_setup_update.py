"""Updating a copy that came from SuluClip-Setup.exe: the newest version is read from the Releases page, only the exact
file GitHub has the fingerprint of is accepted, and a new version that can't start is taken out again. GitHub, the setup
file and SuluClip itself are stood in for; the installer runs for real on Windows in .github/workflows/release.yml."""
import hashlib, json, os, shutil, stat, subprocess, sys, tempfile
from pathlib import Path
os.environ["SULUCLIP_DATA"] = tempfile.mkdtemp(prefix="pc-setup-")
os.environ.update(SULUCLIP_UPDATE_CHECK="1", SULUCLIP_UPDATE_REPO="example/suluclip", DATABASE_URL="")
sys.path.insert(0, ".")
from studio import config, updates   # noqa: E402
fails = []


def check(n, got, want=True):
    ok = got == want
    print(("PASS " if ok else "FAIL ") + n + ("" if ok else f"   got {got!r}")); ok or fails.append(n)


# ---- what is newer
class R:
    def __init__(self, code, d=None):
        self.status_code, self._d = code, d

    def json(self):
        return self._d


body = b"the new setup file"
rel = {"tag_name": "v1.10.0", "published_at": "2026-12-23T10:00:00Z", "body": "## New\n- **Punjabi** captions\n- One-click updates\nplain line",
       "assets": [{"name": "SuluClip-source.zip"}, {"name": "SuluClip-Setup.exe", "digest": "sha256:" + hashlib.sha256(body).hexdigest(),
                                                    "browser_download_url": "https://github.com/example/suluclip/releases/download/v1.10.0/SuluClip-Setup.exe"}]}
answer = {"r": R(200, rel)}
updates.httpx.get = lambda url, **k: answer["r"]
updates.SETUP, updates.VERSION, updates.RUNNING = True, "1.9.3", ""
got = updates.check(force=True)
check("a newer version on the Releases page is noticed (1.10 is newer than 1.9)", (got["latest"], got["current"]), ("1.10.0", "1.9.3"))
check("...with what is new in it", [n["title"] for n in got["notes"]], ["Punjabi captions", "One-click updates"])
check("...and can be installed from the dashboard", updates.can_install(), (True, ""))
updates.VERSION = "1.10.0"
check("the same version is not an update", updates.check(force=True), None)
updates.VERSION = "2.0.0"
check("an older one isn't either", updates.check(force=True), None)
updates.VERSION, answer["r"] = "1.9.3", R(404)
check("a private repository: nothing is found, and the page can say it couldn't look", (updates.check(force=True), updates.state()["reached"]), (None, False))
nodigest = json.loads(json.dumps(rel)); del nodigest["assets"][1]["digest"]
answer["r"] = R(200, nodigest)
updates.check(force=True)
check("a setup file without a fingerprint is not installed", updates.can_install()[0], False)

# ---- the download
class S:
    def __init__(self, data):
        self.data = data

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def raise_for_status(self):
        pass

    def iter_bytes(self, n):
        yield self.data


to, asset = config.DATA_DIR / "update" / "s.exe", {"url": rel["assets"][1]["browser_download_url"], "sha": hashlib.sha256(body).hexdigest()}


def fetched(data, a=asset):
    updates.httpx.stream = lambda *x, **k: S(data)
    try:
        updates._fetch_setup(a, to)
        return to.read_bytes() == data
    except RuntimeError:
        return "refused, kept" if to.exists() else "refused"


check("the file GitHub describes is accepted", fetched(body), True)
check("any other file is refused and thrown away", fetched(body + b"!"), "refused")
check("a download that isn't on GitHub is refused", fetched(body, dict(asset, url="https://elsewhere.example/s.exe")), "refused")

# ---- putting it in place, and back (a small stand-in for SuluClip: a page that answers, or doesn't)
if os.name != "nt":
    START = """import subprocess, sys, os
if open("web/ok").read() != "yes": sys.exit(1)
subprocess.Popen([sys.executable, "-c", '''
import http.server, os
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self): self.send_response(200); self.end_headers(); self.wfile.write(open("VERSION", "rb").read())
    def do_POST(self): self.send_response(200); self.end_headers(); os._exit(0)
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", int(os.environ["SULUCLIP_PORT"])), H).serve_forever()
'''], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
"""

    def trial(ok, port):
        top = Path(tempfile.mkdtemp(prefix="pc-apply-"))
        for d in ("studio", "web", "data/update", ".venv"):
            (top / d).mkdir(parents=True)
        shutil.copy("studio/apply_update.py", top / "studio"); (top / "studio/__init__.py").write_text("")
        (top / "VERSION").write_text("1.0.0"); (top / "web/ok").write_text("yes"); (top / "web/old.txt").write_text("old")
        (top / "start.py").write_text(START); (top / ".env").write_text("KEY=1"); (top / "data/clip.mp4").write_text("clip")
        setup = top / "data/update/setup"
        setup.write_text(f"#!/bin/sh\nrm -r '{top}/web'; mkdir '{top}/web'; printf '{ok}' > '{top}/web/ok'; printf 1.1.0 > '{top}/VERSION'; echo n > '{top}/new.txt'\n")
        setup.chmod(setup.stat().st_mode | stat.S_IXUSR)
        r = subprocess.run([sys.executable, "-m", "studio.apply_update", str(setup), "1.1.0", str(port), str(top / "data")], cwd=top,
                           capture_output=True, text=True, timeout=120, env={k: v for k, v in os.environ.items() if k != "PYTHONPATH"})
        import urllib.request
        try:
            live = urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=5).read().decode()
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/", data=b"", method="POST"), timeout=5)
        except OSError as e:
            live = live if "live" in dir() else str(e)
        mine = (top / ".env").read_text() == "KEY=1" and (top / "data/clip.mp4").read_text() == "clip"
        out = (r.returncode, live, mine, (top / "web/old.txt").exists(), (top / "data/update/failed.json").exists())
        shutil.rmtree(top, ignore_errors=True)
        return out
    check("a new version is put in place and started; keys and clips stay", trial("yes", 8931), (0, "1.1.0", True, False, False))
    check("one that can't start is taken out: the old version runs again, and the page can say why", trial("no", 8932), (1, "1.0.0", True, True, True))
    (config.DATA_DIR / "update").mkdir(exist_ok=True)
    (config.DATA_DIR / "update" / "failed.json").write_text(json.dumps({"version": "1.1.0", "error": "The new version did not start."}))
    updates._last_failure()
    check("...and that version isn't tried again by itself", (updates._inst["failed"], bool(updates._inst["error"])), ("1.1.0", True))

shutil.rmtree(os.environ["SULUCLIP_DATA"], ignore_errors=True)
print("\nALL PASSED" if not fails else f"\n{len(fails)} FAILED")
sys.exit(1 if fails else 0)
