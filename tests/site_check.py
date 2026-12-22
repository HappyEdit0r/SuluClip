"""The web version (site/), used in a real browser the way a visitor does. Run by .github/workflows/site.yml.

    python tests/site_check.py [address]        (no address: this folder's site/, served with the headers from vercel.json)

1. Without a key: a video with real speech; the captions are written by the speech model in the browser (downloaded for real).
2. With a key: Gemini is stood in for, answering well, busy, cut off and not at all useful; every case must end."""
import functools, http.server, json, subprocess, sys, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT, TMP = Path(__file__).resolve().parent.parent / "site", Path(tempfile.mkdtemp())
SAID = "Welcome to the stream everyone. This is the best moment of the whole video. He really pressed the big red button. Nobody saw that coming."
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}
fails = []


def check(name, ok, got=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"   got {got!r}"), flush=True); ok or fails.append(name)


class Site(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm"}

    def end_headers(self):
        for h in json.loads((ROOT / "vercel.json").read_text())["headers"][0]["headers"]:
            self.send_header(h["key"], h["value"])
        super().end_headers()

    def log_message(self, *a):
        pass


address = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8099/"
if len(sys.argv) < 2:
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 8099), functools.partial(Site, directory=str(ROOT)))
    threading.Thread(target=s.serve_forever, daemon=True).start()

run = lambda *a: subprocess.run(a, check=True, capture_output=True, text=True).stdout      # noqa: E731
run("flite", "-voice", "slt", "-t", SAID, "-o", str(TMP / "say.wav"))
run("ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=45", "-i", str(TMP / "say.wav"), "-filter_complex", "[1:a]adelay=20000,apad[a]", "-map", "0:v", "-map", "[a]",
    "-t", "45", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(TMP / "in.mp4"))
PHRASES = [{"text": w, "start": 5.2 + i * 1.6, "end": 6.6 + i * 1.6} for i, w in enumerate(["ਓਏ ਯਾਰ", "ki ho gia", "he pressed the", "big red button"])]
HEARD = {"start": 5, "end": 22, "phrases": PHRASES}


def wait(g, what, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if g.evaluate(what):
            return True
        time.sleep(.2)
    return False


def page(b, gemini=None):
    g = b.new_context(viewport={"width": 1400, "height": 1000}, accept_downloads=True).new_page()
    g.errors = []
    g.on("console", lambda m: m.type in ("error", "warning") and "404" not in m.text and print("  console:", m.text[:600], flush=True))
    g.on("requestfailed", lambda r: print("  failed:", r.url[:200], r.failure, flush=True))
    g.on("pageerror", lambda e: g.errors.append(str(e))); g.on("dialog", lambda d: d.accept())
    g.route("https://api.github.com/**", lambda r: r.fulfill(status=404, headers=CORS))
    if gemini:
        g.route("https://generativelanguage.googleapis.com/**", gemini)
    g.goto(address)
    return g


def find(g, seconds):
    g.set_input_files("#file", str(TMP / "in.mp4"))
    wait(g, "!document.querySelector('#go').disabled", 60); g.click("#go"); time.sleep(.5)
    return wait(g, "document.querySelector('#busy').hidden && document.querySelectorAll('.item').length > 0", seconds)


def scene(b, name, answer, least):
    asked = []

    def gemini(r):
        if r.request.method == "OPTIONS":
            return r.fulfill(status=200, headers=CORS)
        if "pageSize" in r.request.url:
            return r.fulfill(status=200, headers=CORS, json={"models": [{"name": "models/" + n, "supportedGenerationMethods": ["generateContent"]} for n in ("gemini-3.8-flash", "gemini-3.5-flash-lite")]})
        text = lambda t: {"candidates": [{"content": {"parts": [{"text": t}]}}]}      # noqa: E731
        if "find the moments" in r.request.post_data:
            return r.fulfill(status=200, headers=CORS, json=text(json.dumps([{"start": 15, "end": 32, "score": 80, "hook": "He really pressed it", "title": "T", "hashtags": []}])))
        asked.append(r.request.url.split("/")[-1].split(":")[0])
        code, body = answer(len(asked), asked[-1])
        r.fulfill(status=code, headers=CORS, json=text(body) if code == 200 else {"error": {"message": body}})
    g = page(b, gemini)
    g.click("#keyBtn"); g.fill("#key", "k"); g.click("#keySave"); g.wait_for_timeout(500)
    done = find(g, 60); time.sleep(.5)
    n, box = g.locator(".caps input").count(), g.inner_text("#fail") if g.locator("#fail").is_visible() else ""
    check(name, done and not g.errors and (n >= least if least else "Try again" in box and "on this device" in box), (done, n, box, asked, g.errors))
    g.context.close()


with sync_playwright() as pw:
    b = pw.chromium.launch()
    g = page(b)
    check("the page may use all processors for the speech model", g.evaluate("crossOriginIsolated"))
    t = time.time(); done = find(g, 420); took = time.time() - t
    said = " ".join(i.input_value() for i in g.locator(".caps input").all())
    print(f"  heard in {took:.0f} s, download included: {said}")
    words = lambda t: {w.strip(".,!?").lower() for w in t.split()}      # noqa: E731
    check("without a key, the captions are what was said", done and len(words(SAID) & words(said)) >= .8 * len(words(SAID)), (said, g.inner_text("#findErr"), g.errors))
    t = time.time(); g.locator(".edit .ghost", has_text="Write captions again").click(); time.sleep(.3)
    wait(g, "document.querySelector('#busy').hidden", 120); print(f"  again in {time.time() - t:.0f} s")
    check("writing them again works, without a new download", g.locator(".caps input").count() > 3, g.inner_text("#findErr"))
    g.screenshot(path="site.png")
    with g.expect_download(timeout=240000) as d:
        g.locator(".edit .btn.primary").click()
    d.value.save_as(str(TMP / "out.mp4"))
    kinds = run("ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "csv=p=0", str(TMP / "out.mp4")).split()
    check("the clip is saved, with picture and sound", "video,1080,1920" in kinds and "audio" in kinds, kinds)
    g.context.close()
    scene(b, "Gemini answers: captions", lambda n, m: (200, json.dumps(HEARD)), 4)
    scene(b, "Gemini busy at first: captions all the same", lambda n, m: (503, "overloaded") if n == 1 else (200, json.dumps(HEARD)), 4)
    scene(b, "one model's allowance used up: another one writes them", lambda n, m: (429, "Quota PerDay limit") if "lite" in m else (200, json.dumps(HEARD)), 4)
    scene(b, "an answer cut off halfway: what is whole is kept", lambda n, m: (200, json.dumps(HEARD)[:-40]), 3)
    scene(b, "useless answers: it ends, and says what to do", lambda n, m: (200, "sorry"), 0)
    b.close()
print("\nALL PASSED" if not fails else f"\n{len(fails)} FAILED")
sys.exit(1 if fails else 0)
