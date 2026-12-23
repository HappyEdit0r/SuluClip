"""Finding clips with our own engine: short parts, two steps, each clip's texts from its own words only. No model needed."""
import os
import random
import sys
import tempfile
from pathlib import Path

os.environ.update(SULUCLIP_DATA=tempfile.mkdtemp(prefix="suluclip-lb-"), DATABASE_URL="", SULUCLIP_LOCAL_ONLY="1", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np  # noqa: E402

from studio import ai, brain, engine, localbrain  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


engine.installed = lambda: True
asked = []


def call(model, prompt, schema, timeout=None, temperature=0.4, images=None, thinking=""):
    asked.append(prompt)
    full = ai._wrapped(prompt, schema)
    room.append(localbrain.tokens(full) + ai.ENGINE_ANSWER_TOKENS)
    if schema["type"] == "ARRAY":
        times = [float(x[1:x.index("]")]) for x in prompt.splitlines() if x[:1] == "["]
        return [{"start": t, "end": t + 20, "what": f"Moment at {t}", "category": "funny", "score": 90 if n == 1 and len(asked) == 1 else 60} for n, t in enumerate((times[0], times[len(times) // 2]))], 100, 10
    if "second moment" in prompt:
        raise RuntimeError("no answer")
    return {"hook": "My grandmother thought I was talking to burglars, so she hit my monitor", "title": "T", "description": "", "hashtags": ["a b", "c"], "highlight_words": []}, 50, 10


room = []
ai.call = call
PA = "ਅੱਛਾ ਇੱਕ ਮਿੰਟ ਮੈਂ ਸੈਟਿੰਗ ਦੇਖ ਲਵਾਂ ਤੇ ਹੁਣ ਅਸੀਂ ਅਗਲੇ ਹਿੱਸੇ ਵਿੱਚ ਜਾ ਰਹੇ ਹਾਂ".split()
EN = "okay so let me just check the settings here and we go to the next part".split()


def talk(vocab, secs, step):                       # step: seconds a word takes (0.25 is a very fast talker)
    r, t, out = random.Random(1), 0.0, []
    while t < secs:
        out.append({"w": r.choice(vocab), "s": round(t, 2), "e": round(t + step * 0.8, 2)})
        t += step if r.random() < 0.93 else step + 1
    return out


for name, vocab in (("English", EN), ("Punjabi", PA)):
    words = talk(vocab, 3600, 0.25)
    ls = brain.make_lines(words)
    ps = localbrain.parts(ls)
    check(f"an hour of fast {name}: every question fits the engine", max(localbrain.tokens(brain._fmt(p)) for p in ps) + 1500 + ai.ENGINE_ANSWER_TOKENS < engine.CONTEXT)
    check("nothing is left out", {x["s"] for p in ps for x in p} == {x["s"] for x in ls})
    check("each part begins inside the one before", all(b[0]["s"] <= a[-1]["s"] for a, b in zip(ps, ps[1:])))
words = talk(EN, 1500, 0.4)
clips, ai_ = brain.find_clips(words, np.zeros(1500), 1500.0, "My stream", "Me", max_clips=3, min_len=15, max_len=45)
picks, writes = [p for p in asked if p.startswith("You choose")], [p for p in asked if p.startswith("You write")]
check("as many clips as wanted, the best among them", (len(clips), max(c["score"] for c in clips)), (3, 90))
check("one question about texts for each clip kept", len(writes), 3)
check("each from its own words only", all(len(w.split("What is said in the clip:")[1].split()) < 150 for w in writes))
check("the long prompt's example headings aren't in it", any(x in p for p in asked for x in ("rent money", "mic was still on", "buying a house", "really thought")), False)
check("the rules come first, the same every time", len({p.split("Video title:")[0] for p in picks}), 1)
check("a long heading is cut at a word", clips[0]["hook"], "My grandmother thought I was talking to…")
check("in order of time, right lengths", clips == sorted(clips, key=lambda c: c["start"]) and all(14 <= c["end"] - c["start"] <= 46 for c in clips))
check("nothing asked for more room than there is", max(room) < engine.CONTEXT)
for s, want in ((" ".join(PA), "pa"), ("अच्छा एक मिनट मैं सेटिंग देख लेता हूँ", "hi"), ("اچھا ایک منٹ میں سیٹنگ دیکھ لوں", "ur"), (" ".join(EN), "")):
    check(f"its letters say which language: {want or 'other'}", localbrain.spoken(s), want)
engine.save_settings(mode="balanced")
w = [{"w": x, "s": i, "e": i + .5} for i, x in enumerate(EN)]
check("English captions are gone over", localbrain.proofreads(w, "en"))
check("Punjabi ones aren't, also in Roman letters", (localbrain.proofreads([{"w": x, "s": 0, "e": 1} for x in PA]), localbrain.proofreads(w, "pa")), (False, False))
engine.save_settings(mode="fast")
check("nor any in Fast", localbrain.proofreads(w, "en"), False)

# which chip: by how long a usual question takes, for each model on its own
engine.save_settings(mode="quality")
tries = {True: {"ok": True, "speed": 6.2, "read": 12.9, "why": ""}, False: {"ok": True, "speed": 5.2, "read": 31.1, "why": ""}}       # measured on a GTX 1650
engine._try = lambda gpu: {**tries[gpu], "usual": round(engine.usual_seconds(tries[gpu]["read"], tries[gpu]["speed"]))}
engine.start = engine.stop = lambda *a, **k: None
engine._usable_mode = engine.mode
got = engine.choose_hardware()
check("a card that writes faster but reads much slower isn't used", (engine.uses_gpu(), got["gpu"]["usual"], got["cpu"]["usual"]), (False, 350, 177))
engine.save_settings(mode="balanced")
tries[True] = {"ok": True, "speed": 30, "read": 400, "why": ""}
check("another mode is measured on its own", engine.measured(), {})
engine.choose_hardware(again=False)
check("and may use the card", engine.uses_gpu("balanced"), True)
check("the first one's answer stays", engine.uses_gpu("quality"), False)
check("an hour of video, in minutes", (engine.hour_minutes("quality"), engine.hour_minutes("balanced"), engine.hour_minutes("fast")), (24, 3, None))
from studio import load  # noqa: E402
free = [12.0]
load.numbers = lambda: {"cpu": 0, "ram_used": 25.8 - free[0], "ram_total": 25.8}
engine.model_ready = lambda m="": True
check("enough memory: the mode chosen", engine.that_fits("quality"), "quality")
free[0] = 7.0
check("not enough: a lighter one", engine.that_fits("quality"), "balanced")
free[0] = 2.5
try:
    engine.that_fits("quality")
    check("nearly none: it says so instead of freezing the computer", False)
except RuntimeError as e:
    check("nearly none: it says so instead of freezing the computer", "enough free memory" in str(e))
c = brain._tidy({"hashtags": ["ਖ਼ਤਰਨਾਕ", "दादी", "gaming fun", "Привет"], "title": "x"}, 0, 1)
check("hashtags in plain letters, whole", (all(t.isascii() for t in c["hashtags"][:3]), min(map(len, c["hashtags"])) > 3, c["hashtags"][2:]), (True, True, ["gamingfun", "Привет"]))
from studio import roman  # noqa: E402
check("English words mixed in keep their spelling", (roman.to_roman("ਮੇਰਾ ਮਾਨੀਟਰ ਤੋੜ ਦਿੱਤਾ ਸਿਰਫ਼ ਇੱਕ ਹੈਲਥ"), roman.to_roman("रोब्लॉक्स ग्रैनी गेम लाइव")), ("mera monitor tor ditta siraf ik health", "Roblox granny game live"))
def pa_call(model, prompt, schema, timeout=None, temperature=0.4, images=None, thinking=""):  # noqa: E302
    pa_asked.append(prompt)
    return {"hook": "ਦਾਦੀ ਨੇ ਮੈਨੂੰ ਚੋਰ ਸਮਝਿਆ", "title": "ਦਾਦੀ ਨੇ ਮੇਰਾ ਮਾਨੀਟਰ ਤੋੜ ਦਿੱਤਾ", "description": "", "hashtags": ["funny"], "highlight_words": ["ਚੋਰ"]}, 5, 5
pa_asked = []  # noqa: E305
ai.call = pa_call
out, _ = localbrain.write(" ".join(PA), "x")
check("Punjabi is written in Gurmukhi, then put in English letters", ("Gurmukhi" in pa_asked[0], out["title"], out["hook"].isascii()), (True, "Dadi ne mera monitor tor ditta", True))
check("line numbers copied into an answer are taken out", localbrain.unnumbered(["0: ladle", "1: bulate", "2) hai"]), ["ladle", "bulate", "hai"])
check("a number that is said stays", localbrain.unnumbered(["10 goliyan", "mil gayi", "3 monster"]), ["10 goliyan", "mil gayi", "3 monster"])


old = [{"w": f"{i}: {w}", "s": i, "e": i + 1} for i, w in enumerate("ladle bulate hai Granny".split())]
check("captions saved with numbers are cleaned when the clip is made again", [w["w"] for w in localbrain.unnumbered_words(old)], ["ladle", "bulate", "hai", "Granny"])
same = [{"w": "10", "s": 0, "e": 1}, {"w": "goliyan", "s": 1, "e": 2}]
check("others are left as they are", localbrain.unnumbered_words(same) is same, True)


def tr_call(model, prompt, schema, timeout=None, temperature=0.4, images=None, thinking=""):
    n = schema["minItems"]
    tr_asked.append((n, schema["maxItems"]))
    return [f"{i + 1}: मुझे बचा लो" for i in range(n)], 5, 5


tr_asked = []
ai.call = tr_call
got = localbrain.translate(["help me please"] * 15, "rom", "English")
check("translated a few lines at a time, one for one", (tr_asked, len(got)), ([(12, 12), (3, 3)], 15))
check("Hindi in English letters, without the numbers", got[0], "mujhe bacha lo")
check("Punjabi goes through Hindi", (localbrain.translate(["help me please"], "pa", "English"), localbrain.translate(["help me please"], "rpa")), (["ਮੈਨੂੰ ਬਚਾ ਲਓ"], ["mainu bacha lao"]))
tr_asked.clear()
words = [{"w": w, "s": round(i * 0.4, 2), "e": round(i * 0.4 + 0.3, 2)} for i, w in enumerate("मुझे बचा लो कोई यहाँ से".split())]
out, hook = brain.translate_captions(words, "rpa", "t", "")
check("captions of Hindi speech: no question asked", ([w["w"] for w in out], tr_asked), (["mainu", "bacha", "lao", "koi", "ithon"], []))
check("each word on its own moment", [(w["s"], w["e"]) for w in out], [(0.0, 0.3), (0.4, 0.7), (0.8, 1.1), (1.2, 1.5), (1.6, 2.3)])
out, hook = brain.translate_captions(words, "pa", "t", "Save me please")
check("the heading goes with them", (hook, out[0]["w"]), ("ਮੈਨੂੰ ਬਚਾ ਲਓ", "ਮੈਨੂੰ"))
ai.call = lambda *a, **k: ({"hook": "दादी मुझे मत मारो", "title": "दादी का गुस्सा", "description": "", "hashtags": ["granny"], "highlight_words": []}, 5, 5)
c = brain._tidy({**localbrain.write("दादी मुझे मत मारो यार मैं भाग रही हूँ बचाओ")[0], "score": 80}, 0, 20)
ai.call = tr_call
tr_asked.clear()
check("a heading for Punjabi captions comes from the Hindi one", (c["hook"], brain.translate_heading(brain.heading_said(c, "rpa"), "rpa"), tr_asked), ("Dadi mujhe mat maro", "Dadi mainu na maaro", []))
check("one typed by hand is used as it is", brain.heading_said({**c, "hook": "My own"}, "rpa"), "My own")
check("and Hinglish stays Hinglish", brain.heading_said(c, "rom"), c["hook"])
ai.call = lambda *a, **k: (["save me"], 5, 5)
try:
    localbrain.translate(["help me"], "pa", "English")
    check("another language handed back is refused", False)
except RuntimeError:
    check("another language handed back is refused", True)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
