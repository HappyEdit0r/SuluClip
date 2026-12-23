"""Hindi and Punjabi words as the speech models write them down, made clean before anything uses them: finding clips,
headings, captions and subtitle files. Broken letters are mended, half sounds are left out, and the names and words that
the models nearly always get wrong in gaming talk are put right. No AI, nothing leaves this computer."""
import re
import unicodedata

from . import punjabi

# Granny is heard as ग्रनी, ग्रहनी, ग्रयानी, ਗ੍ਰਣੀ, ਗ੍ਰਿਆਣੀ, ਗ੍ਰਹਿਣੀ and a dozen more
_NAMES = ((re.compile("^ग्?र[ह्यैेािआ]*[नण]ी$"), "ग्रैनी"), (re.compile("^ਗ੍?ਰ[ਹ੍ਯੈੇਾਿਆ]*[ਨਣ]ੀ$"), "ਗ੍ਰੈਨੀ"))
_WRONG = {"मई": "मैं", "मै": "मैं", "तजोरी": "तिजोरी", "तेजोरी": "तिजोरी", "तज़ोरी": "तिजोरी", "तेज़ोरी": "तिजोरी", "नाखुन": "नाखून", "जरुर": "ज़रूर", "हू": "हूँ",
          "क्यु": "क्यों", "क्यू": "क्यों", "क्यूँ": "क्यों", "गयी": "गई", "गये": "गए", "बू्ढी": "बूढ़ी", "अममा": "अम्मा", "ਤਜ਼ੋਰੀ": "ਤਿਜੋਰੀ", "ਤਜੋਰੀ": "ਤਿਜੋਰੀ", "ਬੈਟਾ": "ਬੇਟਾ"}
_WRONG = {unicodedata.normalize("NFD", k): v for k, v in _WRONG.items()}
_LONE = re.compile("^(?:[क-मय-हਕ-ਮਯ-ਹ]|अ|उ|ਅ|ਉ)$")        # one letter alone: a breath, or half a word
_GREETING = re.compile("^(हेलो|हलो|हैलो|हेल्लो|ਹੇਲੋ|ਹੈਲੋ|hello|hey|वेलकम|वैलकम|ਵੇਲਕਮ|ਵੈਲਕਮ|welcome)", re.I)


def _mend(w: str) -> str:
    w = punjabi._whole(unicodedata.normalize("NFD", w))
    w = re.sub("[ਾ-ੌ]+(?=[ਾ-ੌ])", "", w)                       # two vowel signs on one letter: the last one
    w = re.sub("(?<=[ਅ-ਔੰਂ])[ਾ-ੌ]", "", w)
    w = re.sub("^[ऀ-ःऺ-ौ्ਂਁ਼-੍ੰੱ]+|[्੍ੱ]+$", "", w)                # signs with no letter to stand on
    return re.sub("([ंँੰਂ])[ंँੰਂ]+", r"\1", w)


def tidy(words: list) -> list:
    """The words ({'w', 's', 'e'}), mended. Times are untouched, words in other letters too."""
    out = []
    for w in words:
        t = w["w"]
        if not re.search("[\u0900-\u097F\u0A00-\u0A7F]", t):
            out.append(w)
            continue
        core = _mend(re.sub("[।॥.,!?]+$", "", t))
        end = re.search("[।॥.,!?]*$", t).group(0)
        if not core or _LONE.match(core):
            continue
        core = next((name for rx, name in _NAMES if rx.match(core)), _WRONG.get(core, core))
        out.append(dict(w, w=unicodedata.normalize("NFC", core) + end))
    return out


def before_greetings(words: list, s: float, e: float, shortest: float) -> float:
    """Where a clip should end when its last part is hellos to the chat ("hello Arjun, welcome, how are you"): a stranger
    leaves there. The end as it was when that isn't so, or when too little would be left."""
    inside = [w for w in words if s <= w["s"] < e]
    at = [w for w in inside if _GREETING.match(w["w"]) and w["s"] > s + (e - s) * 0.45]
    if len(at) < 2:
        return e
    first = at[0]
    last = [w for w in inside if w["s"] < first["s"]]
    if not last or first["s"] - s < shortest:
        return e
    return round(min(first["s"] - 0.05, last[-1]["e"] + 0.6), 2)
