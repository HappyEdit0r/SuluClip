"""Your own words: names, channels and gaming terms the speech model gets wrong. One a line, in Settings, Speech models:

    Harshita Gaming            spelled like this whenever something very close is heard
    sulu clip => SuluClip      exactly this, instead of what is on the left

Kept for each account (vocab.json in its folder), and put right in the words as soon as they are written down, so the clips,
captions and subtitle files all have them. Nothing leaves this computer."""
import difflib
import json
import re

from . import config, ctx

MOST, LONGEST = 200, 60
CLOSE = 0.82                 # how alike (0 to 1) a word has to be heard to be taken for one of yours


def _file(uid=None):
    return config.user_dir(uid or ctx.uid()) / "vocab.json"


def get(uid=None) -> list:
    try:
        d = json.loads(_file(uid).read_text(encoding="utf-8"))
        return [x for x in d if isinstance(x, str)] if isinstance(d, list) else []
    except (OSError, ValueError):
        return []


def save(text) -> list:
    rows = text.splitlines() if isinstance(text, str) else text if isinstance(text, list) else []
    out = []
    for r in rows:
        r = " ".join(re.sub(r"[\x00-\x1f\x7f{}\\]", " ", str(r)).split())[:LONGEST * 2 + 4]
        if r and r not in out and r.strip("=> "):
            out.append(r)
    f = _file()
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(out[:MOST], ensure_ascii=False, indent=1), encoding="utf-8")
    return out[:MOST]


_plain = lambda s: re.sub(r"[^\w]", "", s.lower())                                   # noqa: E731


def _rules(rows) -> list:
    """[(how many words, what is heard, how it is written, only exactly)], the longest first."""
    out = []
    for r in rows:
        heard, arrow, right = r.partition("=>")
        right = (right if arrow else r).strip()
        said = [_plain(x) for x in heard.split() if _plain(x)]
        if said and right:
            out.append((len(said), "".join(said), right, bool(arrow)))
    return sorted(out, key=lambda x: (-x[0], -len(x[1])))


def _same(got: str, want: str, exactly: bool) -> bool:
    if got == want:
        return True
    # a short word is too easily something else, and a name is nearly always heard with its first letter right
    return not exactly and min(len(want), len(got)) >= 5 and got[:1] == want[:1] and abs(len(got) - len(want)) <= 2 \
        and difflib.SequenceMatcher(None, got, want).ratio() >= CLOSE


def fix(words: list, rows=None) -> list:
    """The words with yours put right. A name of several words keeps the times of the words it was heard as."""
    if rows is None:
        uid = ctx.uid_or_none()
        rows = get(uid) if uid else []
    rules = _rules(rows)
    if not rules or not words:
        return words
    plain, out, i = [_plain(w["w"]) for w in words], [], 0
    while i < len(words):
        for n, want, right, exactly in rules:
            # heard as as many words as it has, or run together or split by one ("sulu clip", "suluclip")
            m = next((m for m in dict.fromkeys((n, n + 1, n - 1)) if m >= 1 and i + m <= len(words) and _same("".join(plain[i:i + m]), want, exactly)
                      and all(b["s"] - a["e"] < 1.0 for a, b in zip(words[i:i + m], words[i + 1:i + m]))), 0)
            if m:
                a, b = words[i]["s"], words[i + m - 1]["e"]
                end = re.search(r"[.,!?।۔]*$", words[i + m - 1]["w"]).group(0)
                parts = right.split()
                parts[-1] += end if not parts[-1].endswith(tuple(end) or ("\0",)) else ""
                step = (b - a) / len(parts)
                out += [dict(words[i], w=p, s=round(a + k * step, 3), e=round(a + (k + 1) * step, 3)) for k, p in enumerate(parts)]
                i += m
                break
        else:
            out.append(words[i])
            i += 1
    return out
