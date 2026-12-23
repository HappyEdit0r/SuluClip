"""Hindi and Punjabi words as the speech models write them, made clean; and which of the two languages is spoken."""
import os
import sys
import tempfile
from pathlib import Path

os.environ.update(SULUCLIP_DATA=tempfile.mkdtemp(prefix="suluclip-hd-"), DATABASE_URL="")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np  # noqa: E402

from studio import facecam, heard, roman, spoken  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


def clean(text):
    return " ".join(w["w"] for w in heard.tidy([{"w": x, "s": i, "e": i + 1} for i, x in enumerate(text.split())]))


check("Granny, however she is heard", set(clean("ग्रनी ग्रहनी ग्रयानी ग्रहनीी ग्रहणी गरहनी ग्रैनी").split()), {"ग्रैनी"})
check("in Punjabi letters too", set(clean("ਗ੍ਰਣੀ ਗ੍ਰਿਆਣੀ ਗ੍ਰਹਿਣੀ").split()), {"ਗ੍ਰੈਨੀ"})
check("other words are not Granny", clean("गर्मी रानी गरीब ਰਾਣੀ"), "गर्मी रानी गरीब ਰਾਣੀ")
check("half sounds are left out", clean("र ह देखो अ क वो ਰ ਦੇਖ ਹ"), "देखो वो ਦੇਖ")
check("broken letters are mended", (clean("कोो"), clean("ਮੂੰੰ"), clean("ਕਦੀੀ")), ("को", "ਮੂੰ", "ਕਦੀ"))
check("full stops stay, English is left alone", clean("देखो। oh my god"), "देखो। oh my god")
check("English words in Hindi talk", roman.to_roman("मैंने कनेक्ट नहीं किया हेलो नेवर बैटरी"), "maine connect nahi kiya hello never battery")
hindi = "ਮੈਂ ਤੂੰ ਕੋ ਤੋਂ ਦੇਖ ਤੂੰ ਕਿਆ ਯੇ ਤੋਂ ਮੁਝੇ ਤੂੰ ਸਾਥ ਤੂੰ ਔਰ ਸੀ ਤੂੰ ਤੋਂ"
check("a Hindi streamer heard by the Punjabi model is Hindi", spoken.punjabi_or_hindi(hindi), "hi")
check("a Punjabi one is Punjabi", spoken.punjabi_or_hindi("ਮੈਨੂੰ ਪਤਾ ਉਹਨਾਂ ਨੂੰ ਕਿੱਥੇ ਗਿਆ ਵੀਰੇ ਤੁਸੀਂ ਦੱਸੋ ਤੂੰ ਘਰ ਦੇ ਵਿੱਚ ਨਾਲ"), "pa")
w = [{"w": x, "s": float(i), "e": i + 0.8} for i, x in enumerate("a b c d e f g h i j k l m n o p हेलो अर्जुन वेलकम कैसे हो आप".split())]
check("a clip ends before the hellos", heard.before_greetings(w, 0, 22, 15), 15.95)
check("not when it would be too short", heard.before_greetings(w, 0, 22, 18), 22)
check("one hello is no reason", heard.before_greetings(w[:17], 0, 17, 10), 17)
f = np.full((320, 180), 120, np.uint8)
f[260:] = 5
box = facecam._no_bars({"x": 0.0, "y": 0.35, "w": 1.0, "h": 0.65}, [f] * 10)
check("the black strip under the game is cut off", (round(box["y"], 2), 0.79 < box["y"] + box["h"] <= 260 / 320), (0.35, True))
check("a dark scene is not a strip", facecam._no_bars({"x": 0, "y": 0.35, "w": 1, "h": 0.65}, [np.full((320, 180), 5, np.uint8)] * 9)["h"], 0.65)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
