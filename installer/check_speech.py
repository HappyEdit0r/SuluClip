"""Used by the Release workflow: does the installed SuluClip download its speech model and hear a recording?"""
import sys
import time

sys.path.insert(0, ".")
import soundfile  # noqa: E402

from studio import fetch_model, transcribe  # noqa: E402

until = time.time() + 900
while not fetch_model.ready():          # SuluClip itself downloads it when it first starts
    if time.time() > until:
        sys.exit("The speech model didn't arrive.")
    time.sleep(5)
audio, rate = soundfile.read(sys.argv[1], dtype="int16")
assert rate == 16000, rate
text = " ".join(w["w"] for w in transcribe.transcribe(audio)).lower()
print("Heard:", text)
sys.exit(0 if "stream" in text and "moment" in text else "That isn't what was said.")
