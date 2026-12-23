"""SULU AI Engine with its real models, on made-up talk with known good moments: python tests/engine_check.py fast balanced

Not part of tests/run.py: it downloads gigabytes. Says how long each step took, the memory used, and whether the moments
that were put there on purpose were found."""
import os
import random
import sys
import tempfile
import time
import traceback
from pathlib import Path

os.environ.setdefault("SULUCLIP_DATA", tempfile.mkdtemp(prefix="suluclip-enginecheck-"))
os.environ.update(DATABASE_URL="", SULUCLIP_AI_PROVIDER="", SULUCLIP_AI_MODELS="", SULUCLIP_AI_KEY="", SULUCLIP_AI_KEY_FILE="", SULUCLIP_LOCAL_ONLY="1")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np  # noqa: E402

from studio import ai, brain, engine, localbrain, roman  # noqa: E402

PLAIN = {
    "English": ["okay so let me just check the settings here for a second", "yeah the menu is loading give it a moment", "I think I need to go left over here maybe",
                "let me pick up this stuff first", "so anyway we are just walking to the next part", "chat what time is it for you guys", "okay the map says it is that way"],
    "Hindi": ["अच्छा एक मिनट मैं सेटिंग देख लेता हूँ", "हाँ मेनू अभी लोड हो रहा है", "मुझे लगता है यहाँ से बाएँ जाना है", "पहले ये सामान उठा लेते हैं", "तो अब हम अगले हिस्से में जा रहे हैं"],
    "Punjabi": ["ਅੱਛਾ ਇੱਕ ਮਿੰਟ ਮੈਂ ਸੈਟਿੰਗ ਦੇਖ ਲਵਾਂ", "ਹਾਂ ਮੀਨੂ ਅਜੇ ਲੋਡ ਹੋ ਰਿਹਾ ਹੈ", "ਮੈਨੂੰ ਲੱਗਦਾ ਇੱਥੋਂ ਖੱਬੇ ਜਾਣਾ ਹੈ", "ਪਹਿਲਾਂ ਇਹ ਸਮਾਨ ਚੁੱਕ ਲਈਏ", "ਤੇ ਹੁਣ ਅਸੀਂ ਅਗਲੇ ਹਿੱਸੇ ਵਿੱਚ ਜਾ ਰਹੇ ਹਾਂ"],
}
GOOD = {
    "English": ["wait wait wait what is that behind me oh my god run run run he is right behind me no no no the door is locked why is the door locked I am dead I am so dead "
                "oh my god I actually survived that with one health point chat did you see that one health point that is the craziest escape I have ever had in my life",
                "so my grandmother walked into the room while I was streaming and she thought I was talking to real burglars she picked up a frying pan and she hit my monitor "
                "she broke my monitor to save me from a video game and then she asked me if the burglars were gone I love her so much"],
    "Hindi": ["रुको रुको ये मेरे पीछे क्या है अरे भागो भागो वो मेरे पीछे आ रहा है दरवाज़ा बंद क्यों है मैं मर गया मैं मर गया अरे भाई मैं बच गया सिर्फ एक हेल्थ बची थी तुमने देखा क्या "
              "ये मेरी ज़िंदगी का सबसे खतरनाक पल था",
              "मेरी दादी कमरे में आई और उनको लगा मैं सच में चोरों से बात कर रहा हूँ उन्होंने तवा उठाया और मेरे मॉनिटर पर मार दिया मुझे बचाने के लिए मेरा मॉनिटर तोड़ दिया और फिर पूछा चोर भाग गए क्या"],
    "Punjabi": ["ਰੁਕੋ ਰੁਕੋ ਇਹ ਮੇਰੇ ਪਿੱਛੇ ਕੀ ਹੈ ਓਏ ਭੱਜੋ ਭੱਜੋ ਉਹ ਮੇਰੇ ਪਿੱਛੇ ਆ ਰਿਹਾ ਹੈ ਦਰਵਾਜ਼ਾ ਬੰਦ ਕਿਉਂ ਹੈ ਮੈਂ ਮਰ ਗਿਆ ਮੈਂ ਮਰ ਗਿਆ ਓਏ ਭਰਾ ਮੈਂ ਬਚ ਗਿਆ ਸਿਰਫ਼ ਇੱਕ ਹੈਲਥ ਬਚੀ ਸੀ ਤੁਸੀਂ ਦੇਖਿਆ "
                "ਇਹ ਮੇਰੀ ਜ਼ਿੰਦਗੀ ਦਾ ਸਭ ਤੋਂ ਖ਼ਤਰਨਾਕ ਪਲ ਸੀ",
                "ਮੇਰੀ ਦਾਦੀ ਕਮਰੇ ਵਿੱਚ ਆਈ ਤੇ ਉਹਨੂੰ ਲੱਗਿਆ ਮੈਂ ਸੱਚੀਂ ਚੋਰਾਂ ਨਾਲ ਗੱਲ ਕਰ ਰਿਹਾ ਹਾਂ ਉਹਨੇ ਤਵਾ ਚੁੱਕਿਆ ਤੇ ਮੇਰੇ ਮਾਨੀਟਰ ਤੇ ਮਾਰ ਦਿੱਤਾ ਮੈਨੂੰ ਬਚਾਉਣ ਲਈ ਮੇਰਾ ਮਾਨੀਟਰ ਤੋੜ ਦਿੱਤਾ ਤੇ ਫਿਰ ਪੁੱਛਿਆ ਚੋਰ ਭੱਜ ਗਏ"],
}


# made-up lines in the way a Hindi streamer talks, with the kind of mistakes a speech model makes
SAID = ["अरे बाप रे ये दरवाज़ा किसने खोला", "भैया मेरी मौत का तांडव होने वाला है", "स्लंडीना को मत बुलाना बस", "दादी जी प्लीज़ गलती हो गई", "मुझे बचा लो कोई",
        "चलो चलो जल्दी भागो यहाँ से", "व्हाइट बटन कहाँ है यार", "ये तो मेरे पीछे ही आ रही है", "चैट तुम लोग बताओ अब क्या करूँ", "मैंने कहा था ना ऊपर मत जाओ",
        "गोलियां भी मिल गई वाह", "अब तो पक्का मर गए", "हम दोनों साथ में भागेंगे", "रुको मैं छुप जाती हूँ", "थैंक यू सो मच सब्सक्राइब करने के लिए"]


def translations():
    """Hindi captions in Punjabi, both ways of writing it, and in English."""
    only, shown = dict(localbrain.ONLY), dict(localbrain.EXAMPLES)
    for name, letters, examples in (("examples and only Punjabi letters", only, shown), ("examples", {}, shown), ("only Punjabi letters", only, {})):
        localbrain.ONLY, localbrain.EXAMPLES = letters, examples
        t = time.time()
        try:
            got = localbrain.translate(SAID, "pa", "Hindi")
        except RuntimeError as e:
            print(f"\n{name}: {e}", flush=True)
            continue
        print(f"\n{name}: {len(got)} of {len(SAID)} lines in {time.time() - t:.0f} s", flush=True)
        for a, b in zip(SAID, got):
            print("   ", a, " => ", b, " => ", roman.to_roman(b), flush=True)
    localbrain.ONLY, localbrain.EXAMPLES = only, shown
    words = [{"w": w, "s": round(i * 0.4, 2), "e": round(i * 0.4 + 0.35, 2)} for i, w in enumerate(" ".join(SAID[:6]).split())]
    out, hook = brain.translate_captions(words, "rpa", "Granny stream", "Dadi ji please galti ho gayi")
    print("\nas captions:", " ".join(w["w"] for w in out), "| heading:", hook, flush=True)


def talk(lang, minutes):
    """(words with times, the good moments as (start, end), loudness each second)"""
    r, words, spots, t = random.Random(7), [], [], 0.0
    at = [minutes * 60 * x for x in (0.3, 0.7)]
    while t < minutes * 60:
        good = bool(at) and t >= at[0]
        line = GOOD[lang][len(spots)] if good else r.choice(PLAIN[lang])
        if good:
            at.pop(0)
        a = t
        for w in line.split():
            words.append({"w": w, "s": round(t, 2), "e": round(t + 0.3, 2)})
            t += 0.36
        if good:
            spots.append((a, t))
        t += 1.2
    return words, spots, np.array([-20.0 + r.random() * 3 for _ in range(int(t) + 2)])


def rss():
    try:
        for line in open(f"/proc/{engine._run['proc'].pid}/status", encoding="ascii"):
            if line.startswith("VmRSS"):
                return int(line.split()[1]) / 1e6
    except (OSError, AttributeError):
        pass
    return 0.0


def main():
    failed = 0
    for arg in sys.argv[1:] or ["balanced"]:         # "balanced", or only one kind of video: "fast:Punjabi:25"
        mode, *only = arg.split(":")
        print(f"\n===== {mode}: {engine.MODELS[mode]['label']}", flush=True)
        t = time.time()
        engine.setup(mode)
        print(f"setup, with the download: {time.time() - t:.0f} s; measured: {engine.measured()}", flush=True)
        if only and only[0] == "translate":
            translations()
            continue
        real = ai.call
        sizes = []

        def noted(*a, **k):
            began = time.time()
            try:
                out = real(*a, **k)
                sizes.append((out[1], out[2], round(time.time() - began)))
                return out
            except Exception as e:
                sizes.append((f"{type(e).__name__}: {str(e)[:150]}", len(a[1]), round(time.time() - began)))
                raise
        ai.call = noted
        for lang, minutes in [(only[0], int(only[1]))] if only else (("English", 6), ("Hindi", 6), ("Punjabi", 6), ("English", 25)):
            words, spots, db = talk(lang, minutes)
            sizes.clear()
            t = time.time()
            try:
                clips, _ = brain.find_clips(words, db, float(len(db)), "Test stream", "Tester", 5, 15, 45)
            except Exception:  # noqa: BLE001
                traceback.print_exc()
                clips = []
            hit = [any(min(c["end"], b) - max(c["start"], a) > 0.4 * (b - a) for c in clips) for a, b in spots]
            failed += sum(not h for h in hit)
            print(f"\n{lang}, {minutes} min: found {sum(hit)} of {len(hit)} good moments, {len(clips)} clips, {time.time() - t:.0f} s, "
                  f"{rss():.1f} GB, speed {engine._run['speed']}/s, reads {engine._run['read']}/s\n  questions (in, out, seconds): {sizes}", flush=True)
            for c in clips:
                print("   ", {k: (round(v, 1) if isinstance(v, float) else v) for k, v in c.items() if k in ("start", "end", "score", "title", "hook", "description", "hashtags", "highlight_words", "reason")}, flush=True)
                if lang != "English" and minutes == 6:         # the same clip's texts asked for in English, to compare
                    said = " ".join(w["w"] for w in words if c["start"] <= w["s"] < c["end"])
                    print("        in English:", localbrain.write(said, c["reason"], "Test stream", language="en")[0], flush=True)
        ai.call = real
    engine.stop()
    print(f"\nGood moments missed: {failed}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
# (tried again: Punjabi, Hindi and Urdu written in their own letters, then put in English ones)
