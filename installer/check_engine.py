"""Used by the Test build workflow, on Windows: the whole way from a video to finished clips, with SULU AI Engine only.

    python check_engine.py make <wav> <mp4>       a video with that sound
    python check_engine.py clip <mp4>             put it in, wait, check the clips, their files and other shapes; says the times
    python check_engine.py gone                   is the engine gone after SuluClip was closed by force?"""
import json
import mimetypes
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

APP = "http://127.0.0.1:8787"


def ask(path, body=None, how=None, raw=None, kind="application/json", wait=120):
    data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(APP + path, data=data, method=how or ("POST" if data is not None else "GET"), headers={"Content-Type": kind, "Origin": APP})
    try:
        out = urllib.request.urlopen(r, timeout=wait).read()
    except urllib.error.HTTPError as e:
        sys.exit(f"{path}: {e.code} {e.read().decode(errors='replace')[:400]}")
    return json.loads(out) if out[:1] in b"{[" else out


def engines():
    out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq llama-server.exe", "/FO", "CSV", "/NH"], capture_output=True, text=True).stdout
    return [x for x in out.splitlines() if "llama-server" in x]


def memory():
    return sum(int("".join(ch for ch in x.split('","')[-1] if ch.isdigit()) or 0) for x in engines()) / 1e6


def clip(mp4):
    ai = ask("/api/ai")
    print("Service in use:", ai["in_use"], "| Local only:", ai["local_only"], "| outside service kept:", ai["provider"], ai["has_key"], flush=True)
    if ai["in_use"] != "sulu":
        sys.exit("The engine isn't what is used.")
    b, opts = uuid.uuid4().hex, json.dumps({"lang": "en", "max_clips": 3, "captions": True})
    raw = (f"--{b}\r\nContent-Disposition: form-data; name=\"options\"\r\n\r\n{opts}\r\n--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"test.mp4\"\r\n"
           f"Content-Type: {mimetypes.types_map['.mp4']}\r\n\r\n").encode() + open(mp4, "rb").read() + f"\r\n--{b}--\r\n".encode()
    began, stage, most = time.time(), "", 0.0
    jid = ask("/api/upload", raw=raw, kind=f"multipart/form-data; boundary={b}")["id"]
    while time.time() - began < 1500:
        j = ask("/api/jobs/" + jid)
        most = max(most, memory())
        if j["stage"] != stage:
            stage = j["stage"]
            print(f"  {time.time() - began:6.0f} s  {stage}", flush=True)
        if j["status"] in ("done", "error"):
            break
        time.sleep(1)
    print(f"Status: {j['status']} {j.get('error') or ''} after {time.time() - began:.0f} s; the engine used up to {most:.1f} GB of memory", flush=True)
    done = [c for c in j["clips"] if c["status"] == "done"]
    for c in done:
        print("  ", round(c["start"], 1), round(c["end"], 1), c["score"], "|", c["title"], "|", c["hook"], "|", c["hashtags"], flush=True)
    if j["status"] != "done" or not done:
        sys.exit("No clips were made.")
    c = done[0]
    mp4 = ask(f"/media/{jid}/{c['file']}")
    srt = ask(f"/api/jobs/{jid}/clips/{c['id']}/captions.srt").decode()
    print(f"MP4 {len(mp4) / 1e6:.1f} MB; SRT starts: {srt[:90]!r}", flush=True)
    if mp4[4:8] != b"ftyp" or "-->" not in srt:
        sys.exit("The files aren't right.")
    for shape in ("square", "wide"):
        ask(f"/api/jobs/{jid}/clips/{c['id']}/shape", {"shape": shape, "size": 720})
    for _ in range(120):
        got = next(x for x in ask("/api/jobs/" + jid)["clips"] if x["id"] == c["id"]).get("shapes", {})
        if all(x["state"] != "making" for x in got.values()):
            break
        time.sleep(1)
    print("Other shapes:", got, flush=True)
    if any(x["state"] != "ready" for x in got.values()):
        sys.exit("Another shape failed.")
    s = ask("/api/engine")
    print("Engine:", {k: s[k] for k in ("mode", "gpu_on", "speed", "read", "answers")}, s["machine"], flush=True)


if sys.argv[1] == "make":
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30", "-i", sys.argv[2], "-shortest", "-c:v", "libx264", "-preset", "ultrafast",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", sys.argv[3]], check=True)
elif sys.argv[1] == "clip":
    clip(sys.argv[2])
elif sys.argv[1] == "gone":
    for _ in range(15):
        if not engines():
            sys.exit(0)
        time.sleep(1)
    sys.exit("The engine is still running: " + "; ".join(engines()))
