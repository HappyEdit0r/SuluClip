"""The speech models for real: downloaded the way SuluClip does it, and tried on people reading aloud in Punjabi, Hindi, Urdu
and English (Google's FLEURS recordings, CC-BY-4.0). Needs the internet and about 1.5 GB. Run by .github/workflows/speech.yml.

1. Each model writes down what is said, with few enough mistakes.   2. Auto finds the language of a made-up "video".
3. Word times are right: each word is found again in a cut made at its time."""
import csv, difflib, io, os, subprocess, sys, tarfile, tempfile, time, unicodedata      # noqa: E401
os.environ.setdefault("SULUCLIP_DATA", tempfile.mkdtemp(prefix="pc-real-")); os.environ["DATABASE_URL"] = ""
sys.path.insert(0, ".")
from pathlib import Path   # noqa: E402
import numpy as np, soundfile as sf   # noqa: E402,E401
from studio import brain, fetch_model, roman, spoken, transcribe   # noqa: E402
SETS = {"pa": ("pa_in", 20), "hi": ("hi_in", 18), "ur": ("ur_pk", 25), "en": ("en_us", 15)}      # and the most wrong words in 100 allowed
FROM, SR, N = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/", 16000, 80
fails = []


def check(n, ok, got=""):
    print(("PASS " if ok else "FAIL ") + n + f"   ({got})", flush=True); ok or fails.append(n)


def recordings(code):
    tmp, out = Path(tempfile.mkdtemp()), []
    for a, b in (("audio/dev.tar.gz", "a.tgz"), ("dev.tsv", "a.tsv")):
        subprocess.run(["curl", "-sSfL", "--retry", "4", "-o", str(tmp / b), f"{FROM}{code}/{a}"], check=True)
    said = {r[1]: r[2] for r in csv.reader(open(tmp / "a.tsv", encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE)}
    with tarfile.open(tmp / "a.tgz") as t:
        for m in t:
            k = os.path.basename(m.name)
            if m.isfile() and k in said:
                x, sr = sf.read(io.BytesIO(t.extractfile(m).read()), dtype="float32")
                x = x / max(.05, float(np.abs(x).max())) * .6                     # as loud as a video is
                out.append(((x * 32767).astype(np.int16), said[k]))
                if len(out) == N:
                    return out
    return out


def plain(t):
    t = unicodedata.normalize("NFC", t).lower()
    return "".join(" " if unicodedata.category(c)[0] in "PSC" else c for c in t).split()


def wrong(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (x != y))
    return d[-1]


def get(lang):
    t = time.time(); fetch_model.ensure(lang)
    print(f"  got {fetch_model.label(lang)} in {time.time() - t:.0f} s"); return True


sound = {}
gap = np.zeros(SR // 2, dtype=np.int16)
for lang, (code, most) in SETS.items():
    get(lang)
    rec = recordings(code); sound[lang] = rec
    w = n = 0; t = time.time()
    for x, said in rec:
        got = " ".join(v["w"] for v in transcribe.transcribe(x, lang=lang))
        a, b = plain(said), plain(got); w += wrong(a, b); n += len(a)
    secs = sum(len(x) for x, _ in rec) / SR
    print("  said:", rec[0][1][:110]); print("  got: ", " ".join(v["w"] for v in transcribe.transcribe(rec[0][0], lang=lang))[:110])
    check(f"{fetch_model.label(lang)} is written down well", 100 * w / n <= most, f"{100 * w / n:.0f} of 100 words wrong, {secs / (time.time() - t):.0f} times faster than watching")

rng = np.random.default_rng(3)
have = fetch_model.ready
for lang in SETS:
    want, right, runs = "hi" if lang == "ur" else lang, [], []
    for noise in (0, 1):
        for only in (("pa",), ("hi",)):                  # with only one of the two models on the computer
            fetch_model.ready = lambda k="en", only=only: have(k) and (k not in spoken.INDIC or k in only)
            for v in range(6):                           # a "video": 12 recordings after each other
                x = np.concatenate([p for r, _ in sound[lang][v * 12:v * 12 + 12] for p in (r, gap)])
                if noise:                                # with a game running under it
                    hum = rng.normal(0, 1, len(x)).cumsum(); hum = hum - np.convolve(hum, np.ones(400) / 400, "same")
                    x = np.clip(x + hum / hum.std() * x.std() * .35, -32000, 32000).astype(np.int16)
                t = time.time(); found = spoken.find(x, get if not have("auto") else None); runs.append(time.time() - t)
                right.append(found)
    fetch_model.ready = have
    ok = sum(f == want for f in right)
    check(f"Auto finds {fetch_model.label(lang)}" + (" (heard as Hindi, which sounds the same)" if lang == "ur" else ""), ok >= len(right) - 1 and not any(f and f != want for f in right),
          f"{ok} of {len(right)}, {np.median(runs):.0f} s each, {sorted(set(right))}")

# the captions the AI writes, in Roman letters with bad times, put on the times of the Punjabi model
x = np.concatenate([p for r, _ in sound["pa"][:6] for p in (r, gap)])
words = transcribe.transcribe(x, lang="pa")
heard = [{"w": roman.to_roman(w["w"]), "s": w["s"] + 4, "e": w["e"] + 4} for w in words]
placed = brain._place(heard, words, 0, len(x) / SR)
off = max(abs(a["s"] - b["s"]) for a, b in zip(placed, words))
check("Roman captions 4 seconds late are put on the right moments", off < .35, f"{off:.2f} s off at most, {len(words)} words")
again = ok = 0
for w in words[5:-5:4]:
    a = int(max(0, w["s"] - .7) * SR); piece = transcribe.transcribe(x[a:a + int(2.2 * SR)], lang="pa"); again += 1
    ok += any(difflib.SequenceMatcher(None, v["w"], w["w"]).ratio() > .6 and abs(v["s"] - (w["s"] - a / SR)) < .25 for v in piece)
check("word times are where the words are said", ok / again > .75, f"{ok} of {again} found again within a quarter second")
print("\nALL PASSED" if not fails else f"\n{len(fails)} FAILED")
sys.exit(1 if fails else 0)
