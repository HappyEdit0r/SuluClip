"""Used by the Release workflow, on Windows: does the installed SuluClip update itself from a (stand-in) Releases page?

    python check_update.py serve <port> <setup file> <version>      the stand-in for GitHub
    python check_update.py press <expected version>                 presses Update now and waits for the outcome
    python check_update.py wait <expected version>                  presses nothing: Live updates have to do it
    python check_update.py page <setup file> <version> <notes file> puts a release on the update page (in site/)
    python check_update.py live <version>                           waits until that page is on the website"""
import hashlib
import http.server
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

APP = "http://127.0.0.1:8787"


def serve(port, setup, version):
    data = open(setup, "rb").read()
    page = {"tag_name": "v" + version, "body": "- A test", "assets": [
        {"name": "SuluClip-Setup.exe", "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
         "browser_download_url": f"http://127.0.0.1:{port}/setup"}]}

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            out = data if self.path == "/setup" else json.dumps(page).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)
    http.server.ThreadingHTTPServer(("127.0.0.1", int(port)), H).serve_forever()


def ask(path, post=False):
    r = urllib.request.Request(APP + path, data=b"{}" if post else None, headers={"Content-Type": "application/json", "Origin": APP})
    return json.loads(urllib.request.urlopen(r, timeout=10).read())


def press(expected):
    for _ in range(60):
        st = ask("/api/update")
        if st["found"]:
            break
        time.sleep(2)
    print("Found:", st["found"], "| can install:", st["can"], st["why"], flush=True)
    ask("/api/update/install", post=True)
    gone, until = False, time.time() + 600
    while time.time() < until:
        time.sleep(3)
        try:
            st = ask("/api/update")
        except OSError:
            gone = True
            continue
        if gone:
            print("Back with version", st["version"], "| said:", st["error"] or "nothing", flush=True)
            sys.exit(0 if st["version"] == expected else "That is the wrong version.")
        if st["error"]:
            sys.exit("It stopped: " + st["error"])
    sys.exit("It never came back.")


def wait(expected):
    seen, until = "", time.time() + 900
    while time.time() < until:
        time.sleep(3)
        try:
            st = ask("/api/update")
        except OSError:
            now = "not answering"
        else:
            g = st.get                       # (an old version doesn't say all of this)
            now = f"version {g('version')}, live updates {'on' if g('auto') else 'off'}, {g('doing') or 'waiting'} {g('error') or ''}"
            if g("version") == expected:
                print(now, flush=True)
                return
        if now != seen:
            print(now, flush=True)
            seen = now
    sys.exit("It didn't update by itself.")


def feed():
    """The address of the update page, as SuluClip itself has it."""
    return re.search(r'"(https://[^"]+/updates/[0-9a-f]{24})"', open("studio/updates.py", encoding="utf-8").read()).group(1)


def page(setup, version, notes):
    to = Path("site/updates") / feed().rsplit("/", 1)[1]
    to.mkdir(parents=True, exist_ok=True)
    data = Path(setup).read_bytes()
    (to / "SuluClip-Setup.exe").write_bytes(data)
    body = Path(notes).read_text(encoding="utf-8-sig").split("### Install")[0].strip()
    (to / "latest.json").write_text(json.dumps({
        "tag_name": "v" + version, "published_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "body": body,
        "assets": [{"name": "SuluClip-Setup.exe", "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
                    "browser_download_url": feed() + "/SuluClip-Setup.exe"}]}, indent=1), encoding="utf-8")


def live(version):
    until = time.time() + 600
    while time.time() < until:
        try:
            d = json.loads(urllib.request.urlopen(feed() + "/latest.json", timeout=20).read())
            if d["tag_name"] == "v" + version:
                got = urllib.request.urlopen(d["assets"][0]["browser_download_url"], timeout=120).read()
                if "sha256:" + hashlib.sha256(got).hexdigest() == d["assets"][0]["digest"]:
                    print("The update page has", d["tag_name"], len(got), "bytes")
                    return
        except (OSError, ValueError) as e:
            print("Not yet:", e, flush=True)
        time.sleep(10)
    sys.exit("The website never showed the new version.")


{"serve": serve, "press": press, "wait": wait, "page": page, "live": live}[sys.argv[1]](*sys.argv[2:])
