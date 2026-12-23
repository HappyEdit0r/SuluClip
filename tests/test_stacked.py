"""Upright streams with a small camera strip above the game: the camera gets bigger, the game fills the rest, and neither
is stretched. Made-up pictures; the streamer's face is given, not looked for."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

os.environ.update(SULUCLIP_DATA=tempfile.mkdtemp(prefix="suluclip-st-"), DATABASE_URL="", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np  # noqa: E402

from studio import config, facecam, render, templates  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


work = Path(tempfile.mkdtemp(prefix="suluclip-st-work-"))
config.FONTS_DIR.mkdir(parents=True, exist_ok=True)
for f in (Path(render.__file__).parent / "fonts").glob("*.ttf"):
    shutil.copy(f, config.FONTS_DIR / f.name)


def video(name, w, h, seam=0, ball=60):
    """A white ball on dark in the strip above the seam and one in the middle of the part below it, on moving noise."""
    path = work / name
    r = ball / 2
    parts = [f"color=c=0x303030:s={w}x{h}:r=25,noise=alls=14:allf=t"]
    if seam:
        parts.append(f"drawbox=0:0:{w}:{seam}:0x7090b0:fill")
    balls = [(w * 0.5, seam * 0.5), (w * 0.5, (seam + h) / 2)] if seam else [(w / 2, h / 2)]
    hit = "+".join(f"lt(hypot(X-{x},Y-{y}),{r})" for x, y in balls)
    parts.append(f"format=gray,geq=lum='if({hit},255,min(lum(X,Y),190))'")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", ",".join(parts), "-f", "lavfi", "-i", "sine=440:r=44100", "-t", "3",
                    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv420p", "-c:a", "aac", str(path)], check=True)
    return path


def balls(path, seam):
    """(width, height) of the white ball above and below this row of the finished clip."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", "1.5", "-i", str(path), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], capture_output=True).stdout
    f = np.frombuffer(raw, np.uint8).reshape(1920, 1080) > 225
    out = []
    for part in (f[:seam - 4], f[seam + 4:]):
        ys, xs = np.nonzero(part)
        out.append((int(xs.max() - xs.min()), int(ys.max() - ys.min())))
    return out


face = [(0.5, 0.35, 0.2)] * 12
real = facecam._strip_faces
facecam._strip_faces = lambda path, y, part, n=12: face if y == 0 else [None] * 12
up = video("up.mp4", 360, 640, 190)
found = facecam.stacked(up)
check("the line between camera and game is found", bool(found) and abs(found["cam"]["h"] * 640 - 190) <= 3, True)
check("the camera is above", (found or {}).get("top"), True)
cam, crop = render.stacked_plan(found, 360, 640)
check("the camera gets 42% of the height", cam["bh"], 806)
check("enlarged the same both ways", abs((cam["bw"] / cam["sw"]) / (cam["bh"] / cam["sh"]) - 1) < 0.02, True)
check("the whole height of the camera is kept", cam["sh"] >= 184, True)

clip = {"start": 0.2, "end": 2.8, "hook": "", "look": templates.legacy("bounce", "blur"), "captions": False, "title": "t"}
render.render_clip(up, work / "out", "a", clip, [], 360, 640)
(cw, ch), (gw, gh) = balls(work / "out" / "a.mp4", cam["bh"])
check("round in the camera stays round", abs(cw / ch - 1) < 0.04, True)
check("round in the game stays round", abs(gw / gh - 1) < 0.04, True)
check("the camera is larger than in the stream", cw > 60 * 3 * 1.3, True)

for name, spot, want in (("on the left", 0.2, 0), ("on the right", 0.85, None)):
    c, _ = render.stacked_plan({**found, "face": (spot, 0.1, 0.2)}, 360, 640)
    inside = (spot * 360 - c["sx"]) / c["sw"]
    check(f"a face {name} is inside the picture", 0.1 < inside < 0.9 and 0 <= c["sx"] <= 360 - c["sw"], True)

facecam._stacked.clear()
check("a wide video is left as it is", facecam.stacked(video("wide.mp4", 640, 360)), None)
check("an upright video without a line too", facecam.stacked(video("one.mp4", 360, 640)), None)
big = {"cam": {"x": 0, "y": 0, "w": 1, "h": 0.45}, "game": {"x": 0, "y": 0.45, "w": 1, "h": 0.55}, "face": (0.5, 0.2, 0.3), "top": True}
check("a camera that is big already is left as it is", render.stacked_plan(big, 360, 640), None)
facecam._strip_faces = lambda *a, **k: [None] * 12
facecam._stacked.clear()
check("no face, no camera", facecam.stacked(up), None)
facecam._strip_faces = real
shutil.rmtree(work, ignore_errors=True)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
