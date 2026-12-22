"""Which language is spoken in a video, found from its sound: what "Auto" uses, so nobody has to say it.

Two looks at a few stretches with talking in them. First a small model (Whisper tiny, about 110 MB, downloaded the first
time it is needed) says which language each stretch is in, and most of them must agree. It knows English, Arabic, Russian
and many others well, but it mixes up Punjabi, Hindi and Urdu. So for those, the Punjabi or Hindi speech model writes the
same stretches down, and the little words decide: ਦਾ, ਨੂੰ, ਤੋਂ are Punjabi, the same places in Hindi have का, को, से.

Everything happens on this computer, without the AI service. Hindi and Urdu sound the same when spoken, so those are both
"hi" here; Urdu is there to pick by hand. Not sure means "": the caller then goes on in English, as it always did."""
import collections
import threading

import numpy as np

from . import fetch_model, transcribe

SR = 16000
PIECE, PIECES = 24, 6                          # seconds of each stretch, and how many
INDIC = {"pa", "hi", "ur"}
# What Whisper tiny calls Punjabi, Hindi and Urdu when it gets them wrong
NEAR_INDIC = {"te", "ta", "mr", "bn", "ne", "si", "ml", "gu", "kn", "sd", "sa", "as"}

# Little words only one of the two languages uses, as the Punjabi, Hindi or Urdu model writes them, whichever is here
PUNJABI = set("ਦਾ ਦੀ ਦੀਆਂ ਦਿਆਂ ਨੂੰ ਵਿੱਚ ਵਿਚ ਚ ਤੋਂ ਨਾਲ ਹਨ ਅਤੇ ਤੇ ਸੀ ਇਹ ਉਹ ਮੈਨੂੰ ਤੈਨੂੰ ਸਾਨੂੰ ਤੁਹਾਨੂੰ ਤੁਸੀਂ ਅਸੀਂ ਕਿਉਂ ਕਿਵੇਂ ਕੀਤਾ ਕੀਤੀ ਹੁੰਦਾ ਹੁੰਦੀ ਹੁਣ ਜਾਂਦਾ ਕਰਦਾ ਕਰਦੇ ਸਕਦੇ ਗੱਲ ਇੱਕ "
              "दा दी दियां नु नू नूं नुं विच विच्च तों नाल हन अते सी इह ओह मैनू मैनूं तुसी तुसीं असी असीं हुण गल गल्ल "
              "دا دی نوں وچ توں نال سن اتے سی ایہہ اوہ مینوں تسی اسی ہن".split())
HINDI = set("ਕਾ ਕੋ ਮੇਂ ਮੇ ਸੇ ਔਰ ਹੈਂ ਥਾ ਥੀ ਥੇ ਯੇ ਯਹ ਵੋ ਵਹ ਭੀ ਤੁਮ ਕਿਯਾ ਕਿਆ ਹੂੰ ਹੂਂ ਰਹਾ ਰਹੀ ਰਹੇ ਗਯਾ ਏਕ ਲਿਏ ਮੁਝੇ ਕਰਤੇ ਕਰਨੇ ਸਕਤੇ ਹੋਤਾ ਕੁਛ "
            "का को में से और हैं था थी थे ये यह वो वह भी तुम किया हूं हूँ रहा रही रहे गया एक लिए मुझे करते करने सकते होता कुछ "
            "کا کو میں سے اور ہیں تھا تھی تھے یہ وہ بھی تم کیا ہوں رہا رہی رہے گیا ایک لیے مجھے کرتے کرنے سکتے ہوتا کچھ".split())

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


def punjabi_or_hindi(text: str) -> str:
    """The second look: "pa" or "hi", by the little words in what was written down, or "" when there are too few."""
    words = text.split()
    pa, hi = sum(w in PUNJABI for w in words), sum(w in HINDI for w in words)
    if pa + hi < 4:
        return ""
    return "pa" if pa > hi else "hi"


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
    lang = next((x for x in ("pa", "hi", "ur") if fetch_model.ready(x)), "") or ("pa" if have("pa") else "")
    if not lang:
        return ""
    text = ""
    for p in pieces:                             # one after the other, until there are plenty of little words to go by
        text += " " + " ".join(w["w"] for w in transcribe.transcribe(p, lang=lang))
        if sum(w in PUNJABI or w in HINDI for w in text.split()) >= 25:
            break
    return punjabi_or_hindi(text)
