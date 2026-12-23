"""Which language is spoken in a video, found from its sound: what "Auto" uses, so nobody has to say it.

Two looks at a few stretches with talking in them. First a small model (Whisper tiny, about 110 MB, downloaded the first
time it is needed) says which language each stretch is in, and most of them must agree. It knows English, Arabic, Russian
and many others well, but it mixes up Punjabi, Hindi and Urdu. So for those, the Punjabi or Hindi speech model writes the
same stretches down, and the little words decide: ਦਾ, ਨੂੰ, ਤੋਂ are Punjabi, where Hindi has का, को, से.

Everything happens on this computer, without the AI service. Hindi and Urdu sound the same when spoken, so those are both
"hi" here; Urdu is there to pick by hand. Not sure means "": the caller then goes on in English, as it always did."""
import collections
import threading

import numpy as np

from . import fetch_model, roman, transcribe

SR = 16000
PIECE, PIECES = 24, 8                          # seconds of each stretch, and how many
INDIC = {"pa", "hi", "ur"}
# What Whisper tiny calls Punjabi, Hindi and Urdu when it gets them wrong
NEAR_INDIC = {"te", "ta", "mr", "bn", "ne", "si", "ml", "gu", "kn", "sd", "sa", "as"}

# Little words that tell the two apart, as the Punjabi and the Hindi model write them. Chosen by counting on real recordings
# of both (FLEURS): in the Punjabi model's writing, Punjabi speech has 100 of the first kind for each of the second.
# (Not ਤੂੰ, ਤੋਂ, ਸੀ and ਤੇ: the Punjabi model writes those for the Hindi तू, तो and से as well. An hour of a Hindi streamer had 115
# times ਤੂੰ and was taken for Punjabi. Nor ਰਹੀ, which both have.)
PUNJABI = set("ਦਾ ਦੀ ਦੀਆਂ ਦਿਆਂ ਨੂੰ ਵਿੱਚ ਵਿਚ ਵਿੱਚੋਂ ਨਾਲ ਹਨ ਅਤੇ ਉਹਨਾਂ ਮੈਨੂੰ ਤੈਨੂੰ ਸਾਨੂੰ ਤੁਹਾਨੂੰ ਤੁਸੀਂ ਅਸੀਂ ਕਿਵੇਂ ਕੀਤਾ ਕੀਤੀ ਹੁੰਦਾ ਹੁੰਦੀ ਹੁਣ "
              # everyday talk, which read-aloud recordings have little of
              "ਕਿੱਥੇ ਇੱਥੇ ਉੱਥੇ ਜਿਹੜਾ ਜਿਹੜੀ ਜਿਹੜੇ ਕਿਹੜਾ ਕਿਹੜੀ ਆਪਾਂ ਇਹਨਾਂ ਵੇਖੋ ਵੇਖ ਗੱਲ ਬਈ ਵੀਰੇ ਨਾਲੇ ਹੈਗਾ ਹੈਗੀ ਐਵੇਂ ਬੰਦਾ ਮੁੰਡਾ ਕੁੜੀ "
              "दा दी दे द दियां नु नू नूं नुं विच विच्च तों नाल अते अत अति ए मैनू मैनूं तुसी तुसीं असी असीं हुण गल्ल".split())
HINDI = set("ਕਾ ਕੋ ਮੇਂ ਮੇ ਸੇ ਔਰ ਥਾ ਥੀ ਥੇ ਯੇ ਯਹ ਵੋ ਵਹ ਭੀ ਤੁਮ ਕਿਯਾ ਕਿਆ ਰਹਾ ਗਯਾ ਹੂੰ ਕੈਸੇ ਮੈਨੇ ਤੂਨੇ ਉਸਕੋ ਇਸਕੋ ਏਕ ਲਿਏ ਮੁਝੇ ਕਰਤੇ ਕਰਨੇ ਸਕਤੇ ਹੋਤਾ ਹੋਤੇ ਕੁਛ ਸਾਥ ਲੇਕਿਨ ਜੈਸੇ ਜਬ "
            "का को में से और था थे यह वो वह भी तुम किया हूं हूँ रहा रही एक लिए मुझे करते करने सकते कुछ साथ लेकिन जैसे जब".split())

_lock = threading.Lock()
_finder = [None]


def unload() -> None:
    with _lock:
        _finder[0] = None


def talking(audio: np.ndarray, n: int = PIECES, seconds: int = PIECE) -> list:
    """Up to n stretches of this sound, spread over it, each where talking is most likely: speech goes up and down all the
    time, music and a fan do not, and silence is left out."""
    frame = SR // 20
    size = seconds * SR
    if len(audio) <= size:
        return [audio] if len(audio) > 3 * SR else []
    frames = len(audio) // frame
    level = np.sqrt((audio[:frames * frame].reshape(frames, frame).astype(np.float32) ** 2).mean(axis=1)) + 1
    level = np.log(level)
    long, step = size // frame, 5 * 20                           # a try every 5 seconds
    zones = min(n, max(1, len(audio) // size))
    out = []
    for z in range(zones):
        a, b = z * frames // zones, (z + 1) * frames // zones
        best = max(range(a, max(a + 1, b - long + 1), step),
                   key=lambda i: float(np.abs(np.diff(level[i:i + long])).mean()) * float((level[i:i + long] > np.log(150)).mean()))
        piece = audio[best * frame:best * frame + size]
        if len(piece) > 3 * SR and float(np.sqrt((piece.astype(np.float32) ** 2).mean())) > 100:
            out.append(piece)
    return out


def _guess(pieces: list) -> list:
    """The first look: the language code Whisper tiny gives each stretch."""
    with _lock:
        if _finder[0] is None:
            so, d = transcribe._sherpa(), fetch_model.folder(fetch_model.FINDER)
            _finder[0] = so.SpokenLanguageIdentification(so.SpokenLanguageIdentificationConfig(
                whisper=so.SpokenLanguageIdentificationWhisperConfig(encoder=str(d / "tiny-encoder.int8.onnx"),
                                                                     decoder=str(d / "tiny-decoder.int8.onnx")),
                num_threads=transcribe.THREADS))
        out = []
        for p in pieces:
            s = _finder[0].create_stream()
            s.accept_waveform(SR, p.astype(np.float32) / 32768.0)
            out.append(str(_finder[0].compute(s)))
        return out


def vote(codes: list) -> str:
    """What the first look says about the whole video: a language, "indic" (Punjabi, Hindi or Urdu) or "" (not sure)."""
    if not codes:
        return ""
    indic = sum(c in INDIC for c in codes)
    near = collections.Counter(c for c in codes if c in NEAR_INDIC)
    if indic + sum(near.values()) > len(codes) / 2:
        top = near.most_common(1)
        if indic or not top or top[0][1] <= len(codes) / 2:
            return "indic"
        return top[0][0]                                         # nearly all one other language of India: that one
    code, n = collections.Counter(codes).most_common(1)[0]
    return code if n > len(codes) / 2 else ""


def _marks(text: str) -> tuple:
    words = text.split()
    return sum(w in PUNJABI for w in words), sum(w in HINDI for w in words)


def punjabi_or_hindi(text: str) -> str:
    """The second look: "pa" or "hi", by the little words in what was written down, or "" when there are too few. The Punjabi
    model writes Hindi words as they are, so there the larger number wins. The Hindi model turns most Punjabi words into
    Hindi ones, so there a few Punjabi ones left over (more than 7 in 100) already say it."""
    pa, hi = _marks(text)
    if roman.has_hindi(text):
        return "" if pa + hi < 12 else "pa" if pa > .07 * (pa + hi) else "hi"
    return "" if pa + hi < 3 else "pa" if pa > hi else "hi"


def find(audio: np.ndarray, get=None) -> str:
    """The language spoken in this sound (16 kHz samples), as a two-letter code, or "" when it isn't clear. get(lang) is
    asked for a model that isn't on this computer yet, and says whether it is there now; without it nothing is downloaded."""
    have = lambda lang: fetch_model.ready(lang) or bool(get and get(lang) and fetch_model.ready(lang))      # noqa: E731
    pieces = talking(audio)
    if not pieces or not have(fetch_model.FINDER):
        return ""
    said = vote(_guess(pieces))
    if said != "indic":
        return said
    # The Punjabi model tells them apart best by far; the Hindi one only stands in where nothing may be downloaded
    lang = "pa" if have("pa") else "hi" if fetch_model.ready("hi") else ""
    if not lang:
        return ""
    text = ""
    for p in pieces:                             # one after the other, until there are plenty of little words to go by
        text += " " + " ".join(w["w"] for w in transcribe.transcribe(p, lang=lang))
        if sum(_marks(text)) >= (45 if lang == "pa" else 60):
            break
    return punjabi_or_hindi(text)
