"""Clips ready sooner: when processors stand idle, a clip is drawn in pieces at once and joined. The joined clip is
the same as one drawn in one go: as long, the same number of frames, the same picture at the joins, captions and
heading on the clip's own clock. A failed piece falls back to one go. Real ffmpeg on a made-up video; no AI."""
import os, subprocess, sys, tempfile
from pathlib import Path
os.environ["SULUCLIP_DATA"] = tempfile.mkdtemp(prefix="pc-pieces-"); os.environ["DATABASE_URL"] = ""
sys.path.insert(0, ".")
from studio import media, render, templates   # noqa: E402
fails = []


def check(n, ok, x=""):
    print(("PASS " if ok else "FAIL ") + n + (f"  {x}" if x and not ok else "")); ok or fails.append(n)


src = Path(tempfile.mkdtemp(prefix="pc-pieces-src-")) / "s.mp4"
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i",
                "sine=frequency=440", "-t", "16", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", str(src)], check=True)
words = [{"w": w, "s": 1.0 + i * 0.4, "e": 1.3 + i * 0.4} for i, w in enumerate(("no way he actually did that " * 4).split())]
look = templates.pick(None)[1]
clip = {"start": 2.0, "end": 14.0, "hook": "A heading for this test 😂", "look": look, "captions": True}
out = Path(tempfile.mkdtemp(prefix="pc-pieces-out-"))
render._nvenc_ok = render._qsv_ok = False                # the encoder every piece can share

used = []
real = render._pieces
render._pieces = lambda *a, **k: (used.append(a[7]), real(*a, **k))[1]
render.spare_pieces = lambda: 1
one = render.render_clip(src, out, "one", dict(clip), words, 640, 360)
check("a busy computer draws a clip in one go", not used)
render.spare_pieces = lambda: 3
three = render.render_clip(src, out, "three", dict(clip), words, 640, 360)
check("idle processors: it is drawn in 3 pieces", used == [3], used)


def frames(f):
    r = subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames",
                        "-of", "csv=p=0", str(f)], capture_output=True, text=True)
    return int(r.stdout.strip() or 0)


a, b = out / one["file"], out / three["file"]
check("...as long as the one drawn in one go", abs(media.probe(a)["duration"] - media.probe(b)["duration"]) < 0.1,
      (media.probe(a)["duration"], media.probe(b)["duration"]))
check("...with the same number of frames", frames(a) == frames(b), (frames(a), frames(b)))
check("...and its sound", media.probe(b).get("has_audio", True))


def worst():
    """The least alike pair of frames, the two clips compared frame by frame. (Jumping to a time in each instead can land
    one frame apart, because their keyframes are not in the same places.)"""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(a), "-i", str(b), "-lavfi",
                        "[0:v]setpts=N/30/TB[x];[1:v]setpts=N/30/TB[y];[x][y]psnr=stats_file=-", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    v = [x.split(":")[1] for x in r.stdout.split() if x.startswith("psnr_avg:")]
    return len(v), min((99.0 if x == "inf" else float(x) for x in v), default=0.0)


n, low = worst()                      # captions and heading on screen, both joins included
check("...the same picture in every frame, at the joins too", n == frames(a) and low > 35, (n, low))

render._pieces = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("a piece failed"))
again = render.render_clip(src, out, "again", dict(clip), words, 640, 360)
check("a failed piece: drawn in one go instead", (out / again["file"]).is_file() and frames(out / again["file"]) == frames(a))
check("...and no pieces are left behind", not list(out.glob("*.p*.mp4")))

print("\nALL PASS" if not fails else f"\n{len(fails)} FAILED: {fails}")
sys.exit(1 if fails else 0)
