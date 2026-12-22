"""SULU AI Engine and Local only: nothing goes to an outside AI service, and what was set up there is kept. Needs no download."""
import json
import os
import shutil
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

TMP = tempfile.mkdtemp(prefix="suluclip-engine-")
os.environ.update(SULUCLIP_DATA=TMP, DATABASE_URL="", SULUCLIP_ACCOUNTS="0", SULUCLIP_AI_PROVIDER="", SULUCLIP_AI_MODELS="", SULUCLIP_AI_KEY="",
                  SULUCLIP_AI_KEY_FILE="", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0")
os.environ.pop("SULUCLIP_LOCAL_ONLY", None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import httpx  # noqa: E402

from studio import ai, engine  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


asked, went = [], []


class Fake(BaseHTTPRequestHandler):
    reply = {"items": [{"n": 1}]}

    def do_POST(self):
        asked.append((self.headers.get("Authorization"), json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
        out = json.dumps({"choices": [{"message": {"content": json.dumps(self.reply)}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 9, "completion_tokens": 4},
                          "timings": {"predicted_n": 20, "predicted_per_second": 12.34, "prompt_n": 90, "prompt_per_second": 200.0}}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


srv = HTTPServer(("127.0.0.1", 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
real = httpx.post, httpx.get


def watch(f):
    def g(url, *a, **k):
        went.append(str(url))
        if not str(url).startswith("http://127.0.0.1:"):
            raise httpx.ConnectError("outside")
        return f(url, *a, **k)
    return g


httpx.post, httpx.get = watch(real[0]), watch(real[1])

check("Local only is on from the start", engine.local_only())
check("the engine is the service in use", ai.provider(), "sulu")
check("not ready before it is set up", ai.ready(), False)
try:
    ai.test()
    check("a test before setup says what to do", False)
except ValueError as e:
    check("a test before setup says what to do", "Set up" in str(e))

ai.save("gemini", "gemini-3.5-flash-lite", "", "k" * 30)
before = (Path(TMP) / "ai.json").read_bytes()
check("an outside service can be saved, but isn't used", (ai.provider(), ai.public()["provider"], ai.public()["has_key"]), ("sulu", "gemini", True))
check("nothing listens in (only Gemini can)", (ai.can_hear(), ai.audio_models(), ai.hear("m", "p", (b"x", "audio/wav"), {})), (False, [], None))
check("no picture is sent anywhere", ai.see("what is this", b"jpeg"), ("", 0, 0))
for what in (lambda: ai.list_models("gemini", "", "k" * 30), lambda: ai.save("sulu", "x")):
    try:
        what()
        check("refused", False)
    except ValueError as e:
        check(f"refused: {e}", True)

# the engine's own answers, from a stand-in
engine.start = lambda *a, **k: None
engine.running = lambda: True
engine._run.update(port=srv.server_port, token="secret-of-this-start")
out = ai.call("any", "Say it", {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {"n": {"type": "INTEGER"}}}})
check("an answer comes back as every service's does", out, ([{"n": 1}], 9, 4))
auth, body = asked[-1]
check("with this start's password", auth, "Bearer secret-of-this-start")
check("the shape is enforced", body["response_format"]["json_schema"]["schema"]["properties"]["items"]["type"], "array")
check("the speed is noted", (engine._run["speed"], engine._run["read"]), (12.3, 200.0))
check("nothing went to an outside address", [u for u in went if not u.startswith("http://127.0.0.1:")], [])

# the engine gives up: said in plain words, and still nobody else is asked
engine._run["port"] = 9
try:
    ai.call("any", "Say it", {"type": "ARRAY", "items": {"type": "STRING"}})
    check("an engine that is gone is an error", False)
except Exception as e:  # noqa: BLE001
    check("an engine that is gone is an error, said plainly", "SULU AI Engine" in ai.explain(e))
check("and no outside service is tried instead", [u for u in went if not u.startswith("http://127.0.0.1:")], [])

engine.running = lambda: False
engine.start_soon = lambda: None
try:
    ai.call("any", "Live check", {"type": "ARRAY", "items": {"type": "STRING"}}, timeout=5)
    check("a live recording isn't held up by a start", False)
except ai.Busy:
    check("a live recording isn't held up by a start", True)

engine.save_settings(local_only=False)
check("switched off: the saved service is back as it was", (ai.provider(), ai.key()), ("gemini", "k" * 30))
engine.save_settings(local_only=True)
check("the saved settings were never touched", (Path(TMP) / "ai.json").read_bytes(), before)

# downloads: only the right file is accepted, and an earlier try goes on
good = Path(TMP) / "good.bin"
good.write_bytes(os.urandom(300_000))
sha = engine._sha(good)
to = Path(TMP) / "got.bin"
engine._download(good.as_uri(), to, sha, "The file")
check("a download with the right fingerprint is kept", engine._whole(to, sha))
to.write_bytes(b"cut")
check("a file that changed size is noticed", engine._whole(to, sha), False)
try:
    engine._download(good.as_uri(), Path(TMP) / "wrong.bin", "0" * 64, "The file")
    check("a wrong file is refused", False)
except RuntimeError:
    check("a wrong file is refused and thrown away", not (Path(TMP) / "wrong.bin").exists() and not (Path(TMP) / "wrong.bin.part").exists())

shutil.rmtree(TMP, ignore_errors=True)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
