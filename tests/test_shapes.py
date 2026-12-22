"""Your own words put right, silences cut out, and a clip in square and wide, all with real files."""
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

TMP = tempfile.mkdtemp(prefix="suluclip-shapes-")
os.environ.update(SULUCLIP_DATA=TMP, DATABASE_URL="", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0", SULUCLIP_LOCAL_ONLY="0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from studio import auth, config, ctx, db, jobs, media, render, shapes, vocab  # noqa: E402

KEEP = os.environ.get("KEEP")
bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


W = lambda s: [{"w": w, "s": round(i * 0.4, 2), "e": round(i * 0.4 + 0.3, 2)} for i, w in enumerate(s.split())]      # noqa: E731
says = lambda ws: " ".join(w["w"] for w in ws)                                                                     # noqa: E731
fix = lambda s, *r: says(vocab.fix(W(s), list(r)))                                                                 # noqa: E731
check("a name heard a little wrong", fix("welcome to harshitha gaming everyone", "Harshita Gaming"), "welcome to Harshita Gaming everyone")
check("run together or split", (fix("open suluclip now", "Sulu Clip"), fix("open sulu clip now", "SuluClip")), ("open Sulu Clip now", "open SuluClip now"))
check("one thing into another, with its full stop", fix("nice head short. again", "head short => headshot"), "nice headshot. again")
check("ordinary words are left alone", fix("the game is gone and jam is good", "Jia", "Gamer"), "the game is gone and jam is good")
check("Punjabi too", fix("ਮੇਰਾ ਨਾਮ ਜੀਆ ਹੈ", "ਜੀਆ => Jia"), "ਮੇਰਾ ਨਾਮ Jia ਹੈ")
got = vocab.fix(W("i am flower why tea here"), ["flower why tea => FLOWER YT"])
check("the times stay", (says(got), got[2]["s"], got[3]["e"], got[4]["s"]), ("i am FLOWER YT here", 0.8, 1.9, 2.0))

db.init()
uid = auth.local_user().id
config.FONTS_DIR.mkdir(parents=True, exist_ok=True)
for f in (Path(render.__file__).parent / "fonts").glob("*.ttf"):
    (config.FONTS_DIR / f.name).write_bytes(f.read_bytes())
with ctx.as_user(uid):
    check("kept, cleaned", vocab.save("  Jia  Plays \n\nJia Plays\na{b}\n=>"), ["Jia Plays", "a b"])
d = config.user_dir(uid) / "jobs" / "job-shapes01"
(d / "clips").mkdir(parents=True)
src = d / "source.mp4"
# 12 seconds: a tone (somebody talking) at 0-4 and 7-12, silence between
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=12", "-f", "lavfi", "-i", "sine=f=300:d=12",
                "-af", "volume=enable='between(t,4,7)':volume=0", "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(src)], check=True)
words = [{"w": w, "s": s, "e": s + 0.35} for w, s in zip("Wait what is that behind me run".split(), (0.5, 1, 1.5, 2, 2.5, 3, 7.2))]
(d / "words.json").write_text(json.dumps(words))
job = {"id": "job-shapes01", "user": uid, "dir": str(d), "status": "done", "kind": "video", "creator": None, "title": "t", "created": time.time(), "options": {},
       "source": {"type": "file"}, "source_path": str(src), "width": 1280, "height": 720, "duration": 12,
       "clips": [{"id": "clip01", "start": 0.0, "end": 12.0, "status": "queued", "score": 88, "reason": "", "category": "funny", "hook": "He heard something", "title": "T", "description": "", "hashtags": [], "highlight_words": ["behind"],
                  "captions": True, "style": "bounce", "layout": "blur"}]}
jobs._jobs[job["id"]] = job
clip = job["clips"][0]


def until(f, secs=120):
    end = time.time() + secs
    while time.time() < end and not f():
        time.sleep(0.1)
    return bool(f())


with ctx.as_user(uid):
    jobs._render_one(job, clip, words)
    check("the upright clip is made" + (f" ({clip.get('error')})" if clip.get("error") else ""), clip["status"], "done")
    check("4K isn't offered from a 720p video", shapes.allowed(job), [720, 1080])
    for shape, size, want in (("square", 1080, (1080, 1080)), ("wide", 1080, (1920, 1080)), ("wide", 720, (1280, 720))):
        jobs.make_shape(job["id"], "clip01", shape, size)
        until(lambda: clip["shapes"][f"{shape}-{size}"]["state"] != "making")
        x = clip["shapes"][f"{shape}-{size}"]
        info = media.probe(d / "clips" / x["file"]) if x.get("file") else {}
        check(f"{shape} {size}", ((info.get("width"), info.get("height")), abs(info.get("duration", 0) - 12) < 0.3), (want, True))
        if KEEP and x.get("file"):
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "2.6", "-i", str(d / "clips" / x["file"]), "-frames:v", "1", f"{KEEP}/{shape}{size}.png"])
    try:
        jobs.make_shape(job["id"], "clip01", "wide", 2160)
        check("4K refused", False)
    except ValueError:
        check("4K refused", True)
    jobs.tighten(job["id"], "clip01")
    until(lambda: clip["status"] == "done")
    long = media.probe(d / "clips" / clip["file"])["duration"]
    check(f"the 3 silent seconds are cut out ({long:.1f} s left)", 8.9 < long < 9.8, True)
    check("only there", (len(clip["studio"]["cuts"]), 4 <= clip["studio"]["cuts"][0][0] < 4.3, 6.7 < clip["studio"]["cuts"][0][1] <= 7), (1, True, True))
    from studio import account
    account.delete_clip(job["id"], "clip01")
    check("deleting the clip deletes its shapes", [f.name for f in (d / "clips").glob("clip01-*-*.mp4")], [])
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
os._exit(bool(bad))
