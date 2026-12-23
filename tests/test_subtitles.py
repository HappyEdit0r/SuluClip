"""Captions as .srt and .vtt: the clip's own clock, no overlaps, Studio cuts followed, letters as drawn."""
import json
import os
import re
import sys
import tempfile
from pathlib import Path

TMP = tempfile.mkdtemp(prefix="suluclip-subs-")
os.environ.update(SULUCLIP_DATA=TMP, DATABASE_URL="", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0", SULUCLIP_LOCAL_ONLY="0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from studio import subtitles  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


text = "So this is the first thing I want to say. And then <something> & else happens right here in the middle of the game".split()
words = [{"w": w, "s": 100 + i * 0.4, "e": 100 + i * 0.4 + 0.35} for i, w in enumerate(text)]
d = Path(TMP) / "job"
d.mkdir()
(d / "words.json").write_text(json.dumps(words), encoding="utf-8")
job, clip = {"dir": str(d)}, {"id": "c1", "start": 100.0, "end": 110.0}
srt = subtitles.make(job, clip, "srt")
check("starts at the clip's own start", srt.startswith("1\n00:00:00,000 --> "))
check("a sentence ends a line", srt.split("\n\n")[0].endswith("say."))
sec = lambda t: sum(float(x) * m for x, m in zip(re.split("[:]", t.replace(",", ".")), (3600, 60, 1)))  # noqa: E731
times = [tuple(sec(x) for x in m) for m in re.findall(r"(\S+) --> (\S+)", srt)]
check("no line runs into the next", all(a[1] <= b[0] + 1e-6 for a, b in zip(times, times[1:])) and all(a < b for a, b in times))
check("every word is there", " ".join(x.split("\n", 2)[2].replace("\n", " ").strip() for x in srt.strip().split("\n\n")).split(), text)
check("no line is too long", max(len(x.split("\n")[2]) for x in srt.strip().split("\n\n")) <= subtitles.LINE)
vtt = subtitles.make(job, clip, "vtt")
check("a VTT file", vtt.startswith("WEBVTT\n\n00:00:00.000 --> ") and "&lt;something&gt; &amp; else" in vtt)
cut = dict(clip, studio={"cuts": [[0.0, 4.0]]})
check("a part cut out in the Studio is gone, the rest moves up", subtitles.words_of(job, cut)[0]["w"] == "And" and subtitles.words_of(job, cut)[0]["s"] < 0.1)
hindi = [{"w": w, "s": 100 + i, "e": 100.5 + i} for i, w in enumerate("मैं बच गया".split())]
(d / "words.json").write_text(json.dumps(hindi), encoding="utf-8")
check("Hindi is in Roman letters, as on the clip", bool(re.fullmatch(r"[\x00-\x7f]+", subtitles.make(job, clip, "srt"))))
own = dict(clip, trans_words=hindi, trans_for=[100.0, 110.0, "en2", "hi"])
check("or in its own, when the clip has them so", "बच" in subtitles.make(job, own, "srt"))
(d / "words.json").write_text("[]", encoding="utf-8")
try:
    subtitles.make(job, clip, "srt")
    check("a silent clip says so", False)
except ValueError:
    check("a silent clip says so", True)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
