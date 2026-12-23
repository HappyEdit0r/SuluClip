"""A clip's captions as a subtitle file, for YouTube, an editor or anywhere that takes one: .srt or .vtt. The words, their
letters and their times are the ones drawn on the clip, also after it was cut or slowed down in the Studio."""
from . import brain, clipstudio, jobs, roman

LINE = 42            # letters in a line, the usual limit for subtitles
LONGEST = 5.0        # seconds one stays up
KINDS = {"srt": "application/x-subrip", "vtt": "text/vtt"}


def words_of(job, clip) -> list:
    """The clip's words on the finished clip's own clock."""
    st = clip.get("studio") or {}
    dur = max(0.0, clip["end"] - clip["start"])
    if st.get("over"):                                  # the Studio keeps its own words, already on that clock
        words = [dict(w) for w in st.get("words") or []]
    else:
        said = jobs._drawn_words(job, clip)
        own = (clip.get("trans_for") or [""])[-1] in brain.OWN_SCRIPT
        said = said if own else roman.words(said)
        words = [dict(w, s=max(0.0, w["s"] - clip["start"]), e=min(dur, w["e"] - clip["start"])) for w in said if w["e"] > clip["start"]]
        if clipstudio.has_work(clip):
            segs = clipstudio.timeline(st.get("effects"), dur, st.get("cuts") or (), st.get("gaps") or ())
            words = [dict(w, s=clipstudio.out_time(segs, w["s"]), e=clipstudio.out_time(segs, w["e"])) for w in words
                     if clipstudio.kept(segs, (w["s"] + w["e"]) / 2)]
    if st.get("range"):                                 # only this part of it was exported
        a, b = st["range"]
        words = [dict(w, s=max(0.0, w["s"] - a), e=min(b, w["e"]) - a) for w in words if w["e"] > a and w["s"] < b]
    return [w for w in words if str(w.get("w", "")).strip()]


def lines(words: list) -> list:
    """[(start, end, text)]: a new one after a sentence, a pause, 42 letters or 5 seconds; none runs into the next."""
    groups, cur = [], []
    for w in words:
        if cur and (sum(len(x["w"]) + 1 for x in cur) + len(w["w"]) > LINE or w["s"] - cur[-1]["e"] > 0.7
                    or w["e"] - cur[0]["s"] > LONGEST or cur[-1]["w"].rstrip()[-1:] in ".?!।۔"):
            groups.append(cur)
            cur = []
        cur.append(w)
    if cur:
        groups.append(cur)
    out = []
    for i, g in enumerate(groups):
        a, b = g[0]["s"], max(g[-1]["e"], g[0]["s"] + 0.3)
        nxt = groups[i + 1][0]["s"] if i + 1 < len(groups) else b + 0.4
        b = max(a + 0.05, min(b + 0.4, nxt))            # stays a moment longer when there is room
        out.append((a, b, " ".join(" ".join(str(x["w"]).split()) for x in g)))
    return out


def _at(t: float, point: str) -> str:
    ms = max(0, round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d}{point}{ms % 1000:03d}"


def make(job, clip, kind: str) -> str:
    rows = lines(words_of(job, clip))
    if not rows:
        raise ValueError("Nothing is said in this clip, so there are no captions to save.")
    if kind == "vtt":
        safe = lambda s: s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")       # noqa: E731
        return "WEBVTT\n\n" + "\n".join(f"{_at(a, '.')} --> {_at(b, '.')}\n{safe(t)}\n" for a, b, t in rows)
    return "\n".join(f"{i}\n{_at(a, ',')} --> {_at(b, ',')}\n{t}\n" for i, (a, b, t) in enumerate(rows, 1))
