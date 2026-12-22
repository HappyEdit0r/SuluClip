"""Used by the Release workflow: does the installed SuluClip download its speech model and hear a recording?"""
import sys
import time

sys.path.insert(0, ".")
import soundfile  # noqa: E402

from studio import fetch_model, spoken, transcribe  # noqa: E402

until = time.time() + 900
while not fetch_model.ready():          # SuluClip itself downloads it when it first starts
    if time.time() > until:
        sys.exit("The speech model didn't arrive.")
    time.sleep(5)
audio, rate = soundfile.read(sys.argv[1], dtype="int16")
assert rate == 16000, rate
text = " ".join(w["w"] for w in transcribe.transcribe(audio)).lower()
print("Heard:", text)
if "stream" not in text or "moment" not in text:
    sys.exit("That isn't what was said.")


def get(lang):
    fetch_model.ensure(lang)
    return True


found = spoken.find(audio, get)         # Spoken language on Auto
print("Language found:", found)
get("pa")
letters = " ".join(w["w"] for w in transcribe.transcribe(audio, lang="pa"))      # English said to the Punjabi model: Gurmukhi letters
print("The Punjabi model wrote", len(letters), "letters")
for lang in ("auto", "pa"):             # and taken away again
    fetch_model.remove(lang)
sys.exit(0 if found == "en" and any("\u0a00" <= c <= "\u0a7f" for c in letters) else "The language finder or the Punjabi model didn't work.")
