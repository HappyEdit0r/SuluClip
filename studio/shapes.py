"""A clip in another shape or size: square (1:1) or wide (16:9), at 720p, 1080p or, when the video itself is sharp enough,
4K. Drawn from the original video again, with the clip's own captions and heading placed for that shape. The upright clip
stays as it is; each of these is a file of its own beside it."""
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from . import config, render, roman, templates
from .media import NO_WINDOW

SHAPES = {"square": "Square", "wide": "Wide"}
SIZES = (720, 1080, 2160)
FILLS = ("crop", "left", "right", "gameplay", "track", "podcast", "split")


def allowed(job) -> list:
    """The sizes worth making: 4K only from a video that has at least 1440 lines, or it would only be blown up."""
    return [s for s in SIZES if s < 2160 or int(job.get("height") or 0) >= 1440]


def name(clip, shape, size) -> str:
    return f"{clip['id']}-{shape}-{size}.mp4"


def _caption_file(clip, words, a, b, shape, script) -> str:
    """The upright clip's captions and heading, for a lower canvas: the same letters, smaller, near the bottom and top."""
    look = templates.clean_look(clip["look"]) if isinstance(clip.get("look"), dict) else templates.legacy(clip.get("style", "bounce"), "blur")
    tall, k = (1080, 0.72) if shape == "square" else (608, 0.46)     # wide: 1080x608 units, stretched evenly to 16:9
    cap, hook = dict(look["cap"], size=max(20, int(look["cap"]["size"] * k))), dict(look["hook"], size=max(20, int((look["hook"].get("size") or 60) * k)))
    show = cap["show"] and clip.get("captions", True) is not False
    st = render._cap_style
    render_cap = dict(st(look["cap"]), size=cap["size"], outline=max(2, round(st(look["cap"])["outline"] * k)))
    text = render.build_ass(words if show else [], a, b, clip.get("hook") or "", look["cap"], clip.get("highlight_words") or [], int(tall * 0.13), int(tall * 0.83),
                            show_hook=hook["show"], hook_look=hook, script=script, info={"emoji": []}, scaled=render_cap)
    return re.sub(r"PlayResY: \d+", f"PlayResY: {tall}", text, count=1)


def draw(job, clip, shape: str, size: int, folder: Path) -> str:
    """Make the file in `folder`; returns its name. Raises ValueError with what to say when it can't be made."""
    if shape not in SHAPES or size not in allowed(job):
        raise ValueError("Choose Square or Wide, and one of the sizes offered.")
    src = Path(clip["src"]) if clip.get("src") else Path(job.get("source_path") or "")
    if not src.is_file():
        raise ValueError("The original video is no longer kept, so another shape can't be made. Add the video again.")
    from . import brain, jobs
    off = clip.get("src_offset", 0.0) if clip.get("src") else 0.0
    a, b = max(0.0, clip["start"] - off), clip["end"] - off
    script = (clip.get("trans_for") or [""])[-1]
    script = script if script in brain.OWN_SCRIPT else ""
    said = jobs._drawn_words(job, clip)
    said = said if script else roman.words(said)
    local = dict(clip, hook=(clip.get("hook") or "") if script else roman.to_roman(clip.get("hook") or ""))
    words = [dict(w, s=w["s"] - off, e=w["e"] - off) for w in said]
    w, h = (size, size) if shape == "square" else (size * 16 // 9, size)
    fps = config.OUT_FPS
    layout = (clip.get("look") or {}).get("layout") if isinstance(clip.get("look"), dict) else clip.get("layout")
    first = f"[0:v]setpts=PTS-STARTPTS,fps={fps},format=yuv420p"
    if layout in FILLS and shape == "square":
        pic = f"{first},scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1[v0]"
    else:                                       # the whole picture, over a blurred copy of itself where there is room left
        pic = (f"{first},split=2[p][q];[p]scale={w // 8 // 2 * 2}:{h // 8 // 2 * 2}:force_original_aspect_ratio=increase,crop={w // 8 // 2 * 2}:{h // 8 // 2 * 2},"
               f"boxblur=6:2,eq=brightness=-0.12,scale={w}:{h}[bg];[q]scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];"
               "[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v0]")
    work = Path(tempfile.mkdtemp(prefix="pk"))
    out = name(clip, shape, size)
    try:
        (work / "c.ass").write_text(_caption_file(local, words, a, b, shape, script), encoding="utf-8")
        (work / "f").mkdir()
        for f in config.FONTS_DIR.glob("*.ttf"):
            shutil.copyfile(f, work / "f" / f.name)
        cmd = ["ffmpeg", "-y", "-v", "error", "-ss", f"{a:.2f}", "-t", f"{b - a:.2f}", "-i", str(src), "-filter_complex", pic + ";[v0]ass=filename=c.ass:fontsdir=f[v]",
               "-map", "[v]", "-map", "0:a:0?", "-af", render.AUDIO, "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "-pix_fmt"]
        why = ""
        for enc in render.encoders():
            r = subprocess.run(cmd + enc[1] + ["o.mp4"], cwd=work, capture_output=True, text=True, encoding="utf-8", errors="replace",
                               creationflags=NO_WINDOW, timeout=render.RENDER_SECONDS * (4 if size > 1080 else 1))
            if r.returncode == 0:
                break
            why = r.stderr[-600:]
        else:
            raise RuntimeError(f"Drawing it failed: {why}")
        shutil.move(str(work / "o.mp4"), str(folder / out))
        return out
    finally:
        shutil.rmtree(work, ignore_errors=True)
