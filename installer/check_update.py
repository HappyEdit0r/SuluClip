"""Used by the Release workflow, on Windows: does the installed SuluClip update itself from a (stand-in) Releases page?

    python check_update.py serve <port> <setup file> <version>      the stand-in for GitHub
    python check_update.py press <expected version>                 presses Update now and waits for the outcome"""
import hashlib
import http.server
import json
import sys
import time
import urllib.request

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


serve(*sys.argv[2:]) if sys.argv[1] == "serve" else press(sys.argv[2])
