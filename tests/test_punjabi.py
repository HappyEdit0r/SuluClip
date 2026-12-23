"""Hindi speech as Punjabi captions, word by word, with no AI."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from studio import punjabi  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


for hindi, pa, ro in (
        ("अरे बाप रे ये दरवाज़ा किसने खोला", "ਹਾਏ ਓ ਰੱਬਾ ਇਹ ਦਰਵਾਜ਼ਾ ਕੀਹਨੇ ਖੋਲ੍ਹਿਆ", "haaye o rabba eh darvaza kihne kholeya"),
        ("भैया मेरी मौत का तांडव होने वाला है", "ਵੀਰੇ ਮੇਰੀ ਮੌਤ ਦਾ ਤਾਂਡਵ ਹੋਣ ਵਾਲਾ ਹੈ", "veere meri maut da taandav hon wala hai"),
        ("स्लंडीना को मत बुलाना बस", "ਸਲੈਂਡਰੀਨਾ ਨੂੰ ਨਾ ਬੁਲਾਉਣਾ ਬੱਸ", "Slendrina nu na bulauna bas"),
        ("चलो चलो जल्दी भागो यहाँ से", "ਚਲੋ ਚਲੋ ਛੇਤੀ ਭੱਜੋ ਇੱਥੋਂ", "chalo chalo chheti bhajjo ithon"),
        ("तुम लोग बताओ अब क्या करूँ", "ਤੁਸੀਂ ਸਾਰੇ ਦੱਸੋ ਹੁਣ ਕੀ ਕਰਾਂ", "tusi saare dasso hun ki karaan"),
        ("मैंने कहा था ना ऊपर मत जाओ", "ਮੈਂ ਕਿਹਾ ਸੀ ਨਾ ਉੱਤੇ ਨਾ ਜਾਓ", "main keha si na utte na jaao"),
        ("मैं उनके साथ नहीं जाऊँगी", "ਮੈਂ ਉਹਨਾਂ ਦੇ ਨਾਲ ਨਹੀਂ ਜਾਵਾਂਗੀ", "main ohna de naal nahi jaavangi"),
        ("दरवाजा बंद कर दो", "ਦਰਵਾਜ਼ਾ ਬੰਦ ਕਰ ਦਿਓ", "darvaza band kar deo"),
        ("थैंक यू सो मच सब्सक्राइब करने के लिए", None, "thank you so much subscribe karan layi")):
    got = punjabi.text(hindi), punjabi.text(hindi, True)
    check(ro, got, (pa or got[0], ro))
check("we, and they", (punjabi.text("हम दोनों साथ में भागेंगे", True), punjabi.text("वो लोग हमको मारेंगे", True)), ("asi doven naal bhajjange", "oh lok saanu maarange"))
check("give, and two", (punjabi.text("छोड़ दो", True), punjabi.text("दो बटन", True)), ("chhadd deo", "do button"))
check("where, and said", (punjabi.text("वो कहा है", True), punjabi.text("उसने कहा था", True)), ("oh kithe hai", "ohne keha si"))
check("vowel signs that can't be there", punjabi.text("केे कोो नहींा", True), "de nu nahi")
check("doubled letters and n sounds in Punjabi spelling", (punjabi.spell("मम्मी"), punjabi.spell("बच्चा"), punjabi.spell("गंदा")), ("ਮੱਮੀ", "ਬੱਚਾ", "ਗੰਦਾ"))
check("English is left alone", punjabi.text("oh my god भागो", True), "oh my god bhajjo")
w = [{"w": x, "s": i * 1.0, "e": i + 0.8} for i, x in enumerate("यहाँ से सबसे पहले भागो।".split())]
out = punjabi.captions(w, True)
check("the time of a word that is gone goes to the one before", [(x["w"], x["s"], x["e"]) for x in out][:3], [("ithon", 0.0, 1.8), ("sab", 2.0, 2.4), ("ton", 2.4, 2.8)])
check("full stops stay", out[-1]["w"], "bhajjo.")
check("no Hindi letter is ever left", any(0x900 <= ord(c) <= 0x97F and c != "।" for c in punjabi.text("क्षमा ज्ञान ऋषि कृपा श्री हृदय ॐ ॅ ॉ ऽ ऱ")), False)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
