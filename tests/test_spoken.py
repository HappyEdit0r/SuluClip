"""Spoken language on Auto (Punjabi, Hindi, English...), captions in Roman letters timed by a model that writes Gurmukhi,
and "Only the best ones". No model is downloaded and no AI is called: both are stood in for. The real models are tried on
real speech in tests/speech_check.py."""
import os, sys, tempfile, time
os.environ["SULUCLIP_DATA"] = tempfile.mkdtemp(prefix="pc-spoken-"); os.environ["DATABASE_URL"] = ""
os.environ.pop("SULUCLIP_MODELS", None)
os.environ.update(SULUCLIP_ACCOUNTS="0", SULUCLIP_AI_KEY="", SULUCLIP_AI_KEY_FILE="")
sys.path.insert(0, ".")
import numpy as np   # noqa: E402
from studio import auth, brain, config, creators, ctx, db, fetch_model, jobs, live, roman, spoken, transcribe   # noqa: E402
db.init()
fails = []


def check(n, got, want=True):
    ok = want(got) if callable(want) else got == want
    print(("PASS " if ok else "FAIL ") + n + ("" if ok else f"   got {got!r}")); ok or fails.append(n)


PA = "ਓਏ ਯਾਰ ਇਹ ਕੀ ਹੋ ਗਿਆ ਮੈਨੂੰ ਨਹੀਂ ਪਤਾ ਸੀ ਕਿ ਇਹ ਗੱਡੀ ਇੰਨੀ ਤੇਜ਼ ਚੱਲਦੀ ਆ ਵੇਖੋ ਪੁਲਿਸ ਪਿੱਛੇ ਲੱਗ ਗਈ ਹੁਣ ਸਬਸਕ੍ਰਾਈਬ ਕਰੋ"
HI_BY_PA = "ਯਾਰ ਯੇ ਕਿਆ ਹੋ ਰਹਾ ਹੈ ਮੁਝੇ ਨਹੀਂ ਪਤਾ ਥਾ ਕਿ ਯੇ ਗਾੜੀ ਇਤਨੀ ਤੇਜ਼ ਹੈ ਔਰ ਪੁਲਿਸ ਪੀਛੇ ਆ ਰਹੀ ਹੈ"      # Hindi, as the Punjabi model writes it

# ---- the first look: most stretches must agree
check("English stays English", spoken.vote(["en"] * 6), "en")
check("one odd stretch changes nothing", spoken.vote(["en", "en", "cy", "en", "en", "hi"]), "en")
check("Punjabi, called all sorts of things, is one of the three", spoken.vote(["hi", "te", "ur", "hi", "si", "ko"]), "indic")
check("...a video in Tamil is not", spoken.vote(["ta", "ta", "ta", "te", "ta"]), "ta")
check("no agreement is no answer", (spoken.vote(["en", "ko", "tl", "ru"]), spoken.vote([])), ("", ""))
# ---- the second look: the little words
check("Punjabi is told by its little words", spoken.punjabi_or_hindi(PA), "pa")
check("Hindi is, even as the Punjabi model writes it", spoken.punjabi_or_hindi(HI_BY_PA), "hi")
check("...and as its own model does", spoken.punjabi_or_hindi("यार मुझे नहीं पता था और वो भी साथ में एक को लिए रहा था लेकिन यह"), "hi")
check("...but Punjabi leaves a few of its words even there", spoken.punjabi_or_hindi("यार मुझे नहीं पता था और वो भी विच एक को लिए रहा था लेकिन यह दी"), "pa")
check("too few words is no answer", spoken.punjabi_or_hindi("ਯਾਰ ਹਾਂ ਜੀ"), "")
check("no word counts for both", spoken.PUNJABI & spoken.HINDI, set())

# ---- which stretches are listened to: talking, not silence or a steady tone
rng, sr = np.random.default_rng(1), 16000
tone = (3000 * np.sin(np.arange(sr * 60) * .2)).astype(np.int16)
talk = (rng.normal(0, 2500, sr * 60) * (np.sin(np.arange(sr * 60) / sr * 2 * np.pi * 3) > 0)).astype(np.int16)
got = spoken.talking(np.concatenate([tone, talk]), n=1)
check("a stretch with talking is picked over a steady tone", len(got) == 1 and float((np.abs(got[0]) < 5).mean()) > .3)
check("silence has nothing to listen to", spoken.talking(np.zeros(sr * 90, dtype=np.int16)), [])
check("a short clip is used whole", [len(x) for x in spoken.talking(talk[:sr * 10])], [sr * 10])

# ---- both looks together, and which models are asked for
here, asked = set(), []
fetch_model.ready = lambda lang="en": lang in here
spoken._guess = lambda pieces: guess
transcribe.transcribe = lambda a, on_progress=None, lang="en": [{"w": w, "s": 0, "e": 0} for w in written.split()]


def get(lang):
    asked.append(lang); here.add(lang); return True


guess, written = ["en"] * 5, ""
check("English needs the finder only", (spoken.find(talk, get), asked), ("en", ["auto"]))
guess, written = ["hi", "ur", "te"], PA
check("Punjabi asks for the Punjabi model too", (spoken.find(talk, get), asked), ("pa", ["auto", "pa"]))
written = HI_BY_PA
check("Hindi is found with the model that is already here", (spoken.find(talk, get), asked), ("hi", ["auto", "pa"]))
here.clear()
check("nothing is downloaded when nobody allows it", spoken.find(talk), "")

# ---- a video on Auto
with ctx.as_user(auth.local_user().id):
    job = {"id": "x", "user": ctx.uid(), "clips": [], "options": {}, "progress": 0}
    jobs._set = lambda j, **k: j.update(k)
    jobs._get_model = lambda j, lang: get(lang)
    check("YouTube's word for the language is taken when it is English", jobs._find_language(job, talk, ([], "en-US")), ("en", True))
    written = PA
    check("...but Punjabi it took for Hindi is written down here instead", jobs._find_language(job, talk, ([], "hi")), ("pa", False))
    written = HI_BY_PA
    check("...and real Hindi keeps YouTube's words", jobs._find_language(job, talk, ([], "hi")), ("hi", True))
    spoken_find, spoken.find = spoken.find, lambda *a: 1 / 0
    check("if finding out fails, the video still goes on", jobs._find_language(job, talk, None), ("", True))
    spoken.find = spoken_find
    c = creators.create({"name": "Someone"})
    check("a new streamer is on Auto, and recorded in English until something else is found", (c["lang"], creators.speaks(c)), ("auto", "en"))
    creators.update(c["id"], {"lang_found": "pa"})
    check("...then in what their last video was", creators.speaks(creators.get(c["id"])), "pa")
    creators.update(c["id"], {"lang": "en"})
    check("...unless one is picked by hand", creators.speaks(creators.get(c["id"])), "en")
old = creators._fix({**creators.DEFAULTS, "name": "Old", "lang": "en"})
check("a streamer from before Auto moves to it once", (old["lang"], creators._fix({**old, "lang": "en"})["lang"]), ("auto", "en"))
check("...one set to Arabic stays Arabic", creators._fix({**creators.DEFAULTS, "lang": "ar"})["lang"], "ar")

# ---- captions in Roman letters, on the moments of the Gurmukhi words
roman_words = "Oye yaar, eh ki ho gaya? Mainu nahi pata si ke eh gaddi inni tez chaldi aa. Dekho police pichhe lag gayi, hun subscribe karo!".split()
near = [{"w": w, "s": round(3 + i * .4, 2), "e": round(3.3 + i * .4, 2)} for i, w in enumerate(PA.split())]
late = [{"w": w, "s": round(7.5 + i * .3, 2), "e": round(7.7 + i * .3, 2)} for i, w in enumerate(roman_words)]
placed = brain._place(late, near, 0, 30)
check("every word is within a fifth of a second of when it is said, though the AI's clock was seconds off",
      max(abs(a["s"] - b["s"]) for a, b in zip(placed, near)), lambda x: x < .2)
check("...and the words are the AI's", [w["w"] for w in placed], roman_words)
other = [{"w": w, "s": i, "e": i + .5} for i, w in enumerate("completely different words about something else".split())]
check("words that don't belong together are left alone", brain._place(other, near, 0, 30), other)
check("without an AI, everyday words are spelled the way people type them", " ".join(roman.to_roman(w) for w in "ਓਏ ਕੀ ਹੋ ਗਿਆ ਕਲਿੱਪ ਕਰੋ".split()), "oye ki ho gaya clip karo")
check("Punjabi captions in their own letters are recognised", (roman.in_script(near, "pa"), roman.in_script(near, "hi"), roman.in_script([], "pa")), (True, False, False))
check("the AI is told how to read a Punjabi transcript, and an English one isn't changed",
      (brain.PUNJABI_NOTE in brain._rules(15, 60, PA), brain.PUNJABI_NOTE in brain._rules(15, 60, "hello " * 30)), (True, False))
check('"clip" said on a Punjabi, Hindi or English stream asks for one', [live.Session.asks_for_clip(w) for w in ("ਕਲਿੱਪ", "क्लिप", "clip", "ਯਾਰ")], [True, True, True, False])

# ---- only the best ones
some = lambda *n: [{"score": x, "start": i * 60, "end": i * 60 + 30} for i, x in enumerate(n)]      # noqa: E731
auto = {"auto_count": True, "min_score": 0}
split = lambda *a: tuple([x["score"] for x in part] for part in jobs._strong(*a))                    # noqa: E731
check("on Auto, weak clips are not made to fill up the number", split(auto, some(90, 72, 60, 40), "m"), ([90, 72], [60, 40]))
check("...also next to a better one found earlier", split(auto, some(68), "m", 95), ([], [68]))
check("...ordinary ones are kept when there is nothing better", split(auto, some(62, 58, 50), "m"), ([62, 58], [50]))
check("a number or a score picked by hand is followed as before", (split({"max_clips": 4}, some(90, 30), "m"), split({**auto, "min_score": 20}, some(90, 30), "m")), (([90, 30], []), ([90, 30], [])))
check("so is what someone asked the AI for", split({**auto, "ask": "the crash"}, some(90, 30), "m"), ([90, 30], []))
print("ALL PASSED" if not fails else f"{len(fails)} failed")
sys.exit(1 if fails else 0)
