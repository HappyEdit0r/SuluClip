"""Hindi and Urdu in Roman letters ("Hinglish"), for captions: चूना जो उसको -> chuna jo usko, یار کیا ہے -> yaar kya hai.

Not a translation: the same word, spelled the way people type it in chats. The AI does this when it tidies a
clip's captions (brain.fix_caption_words); this is the fallback for when there is no AI, or it missed a word, so
that a caption is never drawn in Hindi or Urdu script. Urdu is written without most vowels, so common words come
from a list and the rest are spelled from their letters: readable, if not always how a person would type it."""
import re

_VOWELS = {"अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri", "ए": "e", "ऐ": "ai",
           "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e"}
_SIGNS = {"ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o",
          "ौ": "au", "ॉ": "o", "ॅ": "e"}
_CONS = {"क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh",
         "ञ": "n", "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh",
         "न": "n", "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v",
         "श": "sh", "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
         "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "फ़": "f", "ड़": "r", "ढ़": "rh", "य़": "y"}
_NUKTA = {"क": "q", "ख": "kh", "ग": "gh", "ज": "z", "फ": "f", "ड": "r", "ढ": "rh", "य": "y"}
_VIRAMA, _NUKTA_SIGN = "्", "़"
_NASAL = {"ं": "n", "ँ": "n"}
_OTHER = {"ः": "h", "।": ".", "॥": ".", "ॐ": "om", **{chr(0x0966 + i): str(i) for i in range(10)}}
# Common words whose everyday spelling the rules below would not guess.
_WORDS = {"में": "mein", "मैं": "main", "हैं": "hain", "है": "hai", "नहीं": "nahi", "नही": "nahi", "हूँ": "hoon",
          "हूं": "hoon", "क्या": "kya", "क्यों": "kyun", "क्यूँ": "kyun", "यह": "yeh", "वह": "woh", "और": "aur",
          "भी": "bhi", "ही": "hi", "की": "ki", "जी": "ji", "तो": "to", "हाँ": "haan", "हां": "haan", "यहाँ": "yahan",
          "यहां": "yahan", "वहाँ": "wahan", "वहां": "wahan", "कहाँ": "kahan", "कहां": "kahan", "थी": "thi",
          "रही": "rahi", "कभी": "kabhi", "अभी": "abhi", "सभी": "sabhi", "भाई": "bhai", "मुझे": "mujhe",
          "तुम": "tum", "हम": "hum", "आप": "aap", "बहुत": "bahut", "अच्छा": "accha", "ठीक": "theek", "लिए": "liye",
          "मैंने": "maine", "हमने": "humne", "हमें": "humein", "हमको": "humko", "तुम्हें": "tumhein", "नौ": "nau", "ज़रूर": "zaroor", "गई": "gayi", "गए": "gaye",
          "आउंगी": "aaungi", "आऊंगी": "aaungi", "आऊँगी": "aaungi", "आएगी": "aayegi", "आएगा": "aayega", "जाऊंगी": "jaungi", "दूंगी": "dungi", "दूंगा": "dunga",
          "सुनूंगी": "sunungi", "करूंगी": "karungi", "मारूंगी": "marungi", "ओ": "o", "अम्मा": "amma"}
DEVANAGARI = re.compile(r"[ऀ-ॿ]")
OTHER_SCRIPT = re.compile(r"[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]")   # Urdu / Arabic letters


def has_hindi(text: str) -> bool:
    return bool(DEVANAGARI.search(text or ""))


# Russian, Ukrainian, Belarusian and Bulgarian letters: captions keep them, drawn with a font that has them
# (render.CYRILLIC_FOR). A word with any other Cyrillic letter (Kazakh, Serbian...) is spelled in Roman letters.
CYRILLIC = re.compile(r"[\u0400-\u04FF]")
CYRILLIC_KEPT = set("АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюяІіЇїЄєҐґЎў")


def has_cyrillic(text: str) -> bool:
    return bool(CYRILLIC.search(text or ""))


def _cyrillic_kept(word: str) -> bool:
    return all(ch in CYRILLIC_KEPT for ch in word)


GURMUKHI = re.compile(r"[\u0A00-\u0A7F]")
_PA_WORDS = {"ਹੈ": "hai", "ਹੈਂ": "hain", "ਹਨ": "han", "ਹਾਂ": "haan", "ਨਹੀਂ": "nahi", "ਨੀ": "ni", "ਮੈਂ": "main", "ਮੈਨੂੰ": "mainu",
             "ਤੂੰ": "tu", "ਤੈਨੂੰ": "tainu", "ਤੁਸੀਂ": "tusi", "ਅਸੀਂ": "asi", "ਨੂੰ": "nu", "ਵਿੱਚ": "vich", "ਵਿਚ": "vich", "ਕੀ": "ki",
             "ਜੀ": "ji", "ਸੀ": "si", "ਦੀ": "di", "ਵੀ": "vi", "ਹੀ": "hi", "ਇਹ": "eh", "ਉਹ": "oh", "ਕਿਉਂ": "kyon", "ਕਿਵੇਂ": "kiven",
             "ਕਿੱਥੇ": "kithe", "ਇੱਥੇ": "ithe", "ਉੱਥੇ": "uthe", "ਅਤੇ": "ate", "ਬਹੁਤ": "bahut", "ਪੰਜਾਬੀ": "punjabi", "ਪੰਜਾਬ": "punjab",
             "ਸਾਰੇ": "saare", "ਗੱਲ": "gall", "ਠੀਕ": "theek", "ਵੀਰੇ": "veere", "ਵੀਰ": "veer",
             "ਆ": "aa", "ਓਏ": "oye", "ਓਇ": "oye", "ਗਿਆ": "gaya", "ਗਈ": "gayi", "ਗਏ": "gaye", "ਲੱਗ": "lag", "ਇੱਕ": "ik", "ਪਿੱਛੇ": "pichhe",
             "ਅੱਛਾ": "accha", "ਸੱਚੀ": "sacchi", "ਹੋਇਆ": "hoya", "ਆਇਆ": "aaya", "ਲਿਆ": "leya", "ਕਿਹਾ": "keha", "ਰਿਹਾ": "reha",
             # English words Punjabi speakers mix in, as the speech model spells them
             "ਕਲਿੱਪ": "clip", "ਕਲਿਪ": "clip", "ਸਬਸਕ੍ਰਾਈਬ": "subscribe", "ਵੀਡੀਓ": "video", "ਚੈਨਲ": "channel", "ਲਾਈਕ": "like",
             "ਲਾਈਵ": "live", "ਸਟ੍ਰੀਮ": "stream", "ਗੇਮ": "game", "ਪੁਲਿਸ": "police", "ਬ੍ਰੋ": "bro", "ਓਕੇ": "okay", "ਪਲੀਜ਼": "please"}


def _punjabi_word(w: str) -> str:
    """A Punjabi word in Gurmukhi letters, spelled in Roman ones. The two alphabets are laid out alike, so it goes through
    the Hindi rules, with Gurmukhi's own signs put in first: addak doubles the next letter, tippi is an n."""
    import unicodedata
    if w in _PA_WORDS:
        return _PA_WORDS[w]
    whole = unicodedata.normalize("NFD", w)                    # letters with a dot below: always as letter + dot
    out, i = "", 0
    while i < len(whole):
        ch, nxt = whole[i], whole[i + 1:i + 2]
        n = ord(ch)
        if ch == "\u0A71":                                     # addak
            if nxt and "\u0A15" <= nxt <= "\u0A39":
                out += chr(ord(nxt) - 0x100) + _VIRAMA
        elif ch in "\u0A70\u0A02\u0A01":                       # tippi, bindi
            out += "ं"
        elif ch == "\u0A38" and nxt == "\u0A3C":                # sassa with a dot: sh
            out += "श"
            i += 1
        elif ch == "\u0A5C":                                    # rarha
            out += "ड" + _NUKTA_SIGN
        elif ch in "\u0A72\u0A73\u0A74\u0A75" or not 0x0A00 <= n <= 0x0A7F:
            out += "" if 0x0A00 <= n <= 0x0A7F else ch          # bare vowel carriers
        else:
            out += chr(n - 0x100)                              # the same letter in the Hindi block
        i += 1
    # (a stray sign with no letter to sit on would be left as it is)
    return re.sub(DEVANAGARI, lambda m: _SIGNS.get(m.group(0), ""), _word(out))


def in_script(words: list, lang: str) -> bool:
    """Are these caption words written in this language's own letters (Urdu, Hindi or Punjabi)?"""
    letters = {"ur": OTHER_SCRIPT, "hi": DEVANAGARI, "pa": GURMUKHI}.get(lang)
    return bool(letters and words) and sum(bool(letters.search(w.get("w", ""))) for w in words) > len(words) / 2


def needs_roman(text: str) -> bool:
    """Is this in a script that captions should show in Roman letters instead (Hindi, Urdu, Punjabi, Arabic, Greek or Korean
    letters, or Cyrillic letters other than Russian, Ukrainian, Belarusian and Bulgarian ones)?"""
    text = text or ""
    return bool(DEVANAGARI.search(text) or GURMUKHI.search(text) or OTHER_SCRIPT.search(text) or MORE_SCRIPTS.search(text)
                or not _cyrillic_kept("".join(CYRILLIC.findall(text))))


def drawable(text: str) -> bool:
    """Can the caption fonts draw this? They have Latin letters (with accents), digits and punctuation, and the
    Cyrillic letters that are kept (through a stand-in font)."""
    return not any(ch.isalpha() and not (ord(ch) < 0x250 or 0x1E00 <= ord(ch) <= 0x1EFF or ch in CYRILLIC_KEPT)
                   for ch in text or "")


# ---------------------------------------------------------------- other Cyrillic, Greek and Korean letters
MORE_SCRIPTS = re.compile(r"[\u0370-\u03FF\uAC00-\uD7A3]")
_CYR = {"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "zh", "з": "z", "и": "i", "й": "y",
        "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f",
        "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu",
        "я": "ya", "є": "ye", "і": "i", "ї": "yi", "ґ": "g", "ў": "u", "ђ": "dj", "ј": "j", "љ": "lj", "њ": "nj",
        "ћ": "c", "џ": "dz", "ә": "a", "ғ": "g", "қ": "q", "ң": "n", "ө": "o", "ұ": "u", "ү": "u", "һ": "h"}
_GRK = {"α": "a", "β": "v", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "i", "θ": "th", "ι": "i", "κ": "k", "λ": "l",
        "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t", "υ": "y", "φ": "f",
        "χ": "ch", "ψ": "ps", "ω": "o"}
_K_FIRST = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"]
_K_VOWEL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu",
            "eu", "ui", "i"]
_K_LAST = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng",
           "t", "t", "k", "t", "p", "t"]


def _letters(run: str) -> str:
    import unicodedata
    out = []
    for ch in unicodedata.normalize("NFD", run):
        if unicodedata.combining(ch):
            continue                                   # Greek accents
        low = ch.lower()
        r = _CYR.get(low, _GRK.get(low))
        if r is None:
            out.append(ch)
        else:
            out.append(r.capitalize() if ch != low and r else r)
    return "".join(out)


def _korean(run: str) -> str:
    out = []
    for ch in run:
        n = ord(ch) - 0xAC00
        out.append(_K_FIRST[n // 588] + _K_VOWEL[n % 588 // 28] + _K_LAST[n % 28] if 0 <= n < 11172 else ch)
    return "".join(out)


def _word(w: str) -> str:
    if w in _WORDS:
        return _WORDS[w]
    # One unit per letter: [roman consonant or vowel, its vowel or None (None = a consonant with no vowel), is_cons]
    units, i = [], 0
    while i < len(w):
        ch = w[i]
        nxt = w[i + 1] if i + 1 < len(w) else ""
        if ch in _CONS:
            c = _CONS[ch]
            if nxt == _NUKTA_SIGN:
                c = _NUKTA.get(ch, c)
                i += 1
                nxt = w[i + 1] if i + 1 < len(w) else ""
            if nxt == _VIRAMA:
                units.append([c, None, True, False])
                i += 2
                continue
            if nxt in _SIGNS:
                units.append([c, _SIGNS[nxt], True, False])
                i += 2
                continue
            units.append([c, "a", True, True])        # the vowel every Hindi letter carries unless told otherwise
        elif ch in _VOWELS:
            units.append(["", _VOWELS[ch], False, False])
        elif ch in _NASAL:
            if units:
                units[-1][1] = (units[-1][1] or "") + "n"
                units[-1][3] = False
                units[-1].append("nasal")
            else:
                units.append(["n", None, True, False])
        elif ch in _OTHER:
            units.append([_OTHER[ch], None, False, False])
        elif ch == _NUKTA_SIGN or ch == _VIRAMA:
            pass
        else:
            units.append([ch, None, False, False])
        i += 1
    letters = [u for u in units if u[2] or u[1]]
    # Hindi drops the carried "a" at the end of a word, and between a vowel and another vowel-carrying letter
    # (कहना -> kahna, not kahana). Looked at right to left, as speakers do.
    if len(letters) > 1 and letters[-1][3]:
        letters[-1][1] = None
    for k in range(len(letters) - 2, 0, -1):
        u, before, after = letters[k], letters[k - 1], letters[k + 1]
        if u[3] and before[1] and after[2] and after[1] and "nasal" not in before:
            u[1] = None
    # Long vowels the way people type them: doubled only before a consonant that ends a syllable (baat, kaam,
    # aaj), single elsewhere (hamara, pata, ki, tu).
    short = {"aa": "a", "ee": "i", "oo": "u"}
    for k, u in enumerate(letters):
        if u[1] in short:
            after = letters[k + 1] if k + 1 < len(letters) else None
            if after is None or after[1]:
                u[1] = short[u[1]]
    return "".join(u[0] + (u[1] or "") for u in units)


# ---------------------------------------------------------------- Urdu
_UR_WORDS = {"ہے": "hai", "ہیں": "hain", "ہوں": "hoon", "ہو": "ho", "ہی": "hi", "یہ": "ye", "وہ": "wo", "کیا": "kya",
             "کیوں": "kyun", "نہیں": "nahi", "نہ": "na", "میں": "main", "میرا": "mera", "میری": "meri", "میرے": "mere",
             "تو": "to", "کہ": "ke", "کی": "ki", "کا": "ka", "کے": "ke", "کو": "ko", "سے": "se", "پر": "par",
             "اور": "aur", "بھی": "bhi", "تھا": "tha", "تھی": "thi", "تھے": "the", "گیا": "gaya", "گئی": "gayi",
             "رہا": "raha", "رہی": "rahi", "رہے": "rahe", "بہت": "bahut", "اچھا": "achha", "یار": "yaar", "بھائی": "bhai",
             "آپ": "aap", "ہم": "hum", "تم": "tum", "مجھے": "mujhe", "تمہیں": "tumhein", "اب": "ab", "کر": "kar",
             "کرو": "karo", "کرنا": "karna", "دیکھو": "dekho", "چلو": "chalo", "ابھی": "abhi", "کبھی": "kabhi",
             "جی": "ji", "ہاں": "haan", "نا": "na", "اللہ": "Allah", "ٹھیک": "theek", "پتا": "pata", "پتہ": "pata",
             "لیکن": "lekin", "پھر": "phir", "سب": "sab", "کچھ": "kuch", "کون": "kaun", "کہاں": "kahan", "یہاں": "yahan",
             "وہاں": "wahan", "ایک": "ek", "دو": "do", "اپنا": "apna", "اپنی": "apni", "لوگ": "log", "بات": "baat",
             "کام": "kaam", "دن": "din", "آج": "aaj", "کل": "kal", "بس": "bas", "شکریہ": "shukriya", "واہ": "wah",
             "گھر": "ghar", "ہوا": "hua", "ہوئی": "hui", "ہوئے": "hue", "اس": "us", "ان": "un", "جو": "jo", "جب": "jab",
             "تب": "tab", "مگر": "magar", "پاکستان": "Pakistan", "زندگی": "zindagi", "پیسے": "paise", "روپے": "rupay"}
_UR_CONS = {"ب": "b", "پ": "p", "ت": "t", "ٹ": "t", "ث": "s", "ج": "j", "چ": "ch", "ح": "h", "خ": "kh", "د": "d",
            "ڈ": "d", "ذ": "z", "ر": "r", "ڑ": "r", "ز": "z", "ژ": "zh", "س": "s", "ش": "sh", "ص": "s", "ض": "z",
            "ط": "t", "ظ": "z", "غ": "gh", "ف": "f", "ق": "q", "ک": "k", "ك": "k", "گ": "g", "ل": "l", "م": "m",
            "ن": "n", "ہ": "h", "ه": "h", "ة": "a", "ھ": "h"}
_UR_MARKS = {"َ": "a", "ِ": "i", "ُ": "u", "ّ": "", "ْ": "", "ً": "an", "ٰ": "a"}
_UR_DIGITS = {**{chr(0x06F0 + i): str(i) for i in range(10)}, **{chr(0x0660 + i): str(i) for i in range(10)}}
_AR_PUNCT = {"،": ",", "؟": "?", "؛": ";", "٪": "%"}    # Arabic commas and question marks: the caption fonts lack them


def _urdu_word(w: str) -> str:
    if w in _UR_WORDS:
        return _UR_WORDS[w]
    out, prev_cons = [], False
    for i, ch in enumerate(w):
        first, last = i == 0, i == len(w) - 1
        nxt = w[i + 1] if i + 1 < len(w) else ""
        if ch in _UR_MARKS:
            out.append(_UR_MARKS[ch])
            prev_cons = False
            continue
        if ch in _UR_DIGITS:
            out.append(_UR_DIGITS[ch])
            prev_cons = False
            continue
        if ch == "ھ":                     # do chashmi he: the "h" of bh, ph, kh, chh...
            out.append("h")
            continue
        if ch in _AR_PUNCT:
            out.append(_AR_PUNCT[ch])
            prev_cons = False
            continue
        if ch in "اآأإٱ":                 # alef, and alef with hamza or wasla (أنا, إن): Arabic writes these often
            out.append("aa" if ch == "آ" else "i" if ch == "إ" else "a")
            prev_cons = False
            continue
        if ch in "وؤ":
            if first or not prev_cons:
                out.append("w" if nxt not in "اآ" else "w")
                prev_cons = True
            else:
                out.append("o")
                prev_cons = False
            continue
        if ch in "یيئى":
            if first:
                out.append("y")
                prev_cons = True
            else:
                out.append("i" if last else "ee" if prev_cons and nxt not in "اآوؤ" else "y")
                prev_cons = out[-1] == "y"
            continue
        if ch == "ے":
            out.append("e")
            prev_cons = False
            continue
        if ch in "ںن" and ch == "ں":
            out.append("n")
            continue
        if ch in "عء":
            continue
        c = _UR_CONS.get(ch)
        if c is None:
            out.append(ch)
            prev_cons = False
            continue
        if ch in "ہه" and last and prev_cons:
            out.append("a")               # a final ہ after a consonant is a vowel: کہ, بچہ -> bacha
            prev_cons = False
            continue
        if prev_cons and i == 1 or (prev_cons and i == 2 and w[1] == "ھ"):
            out.append("a")               # the short "a" Urdu does not write after a word's first letter: گھر -> ghar
        out.append(c)
        prev_cons = True
    s = "".join(out)
    if re.fullmatch(r"[a-z]{2,}", s) and not re.search(r"[aeiou]", s):
        s = s[:-1] + "a" + s[-1]          # no vowel at all: give it the one Urdu leaves out
    return s


# English words people mix into Punjabi and Hindi talk, mostly about games and streams: the speech models write them as they
# sound, and they are put back in English spelling (not "manitar" or "helth"). (English, Punjabi spellings, Hindi spellings)
_MIXED_IN = (
    ("monitor", "ਮਾਨੀਟਰ ਮੋਨੀਟਰ ਮੌਨੀਟਰ ਮਾਨਿਟਰ", "मॉनिटर मोनिटर मॉनीटर मानिटर"),
    ("health", "ਹੈਲਥ ਹੈਲਥ", "हेल्थ हैल्थ"),
    ("game", "ਗੇਮ", "गेम"),
    ("gaming", "ਗੇਮਿੰਗ", "गेमिंग"),
    ("gamer", "ਗੇਮਰ", "गेमर"),
    ("gameplay", "ਗੇਮਪਲੇ", "गेमप्ले"),
    ("stream", "ਸਟ੍ਰੀਮ ਸਟਰੀਮ", "स्ट्रीम"),
    ("streamer", "ਸਟ੍ਰੀਮਰ ਸਟਰੀਮਰ", "स्ट्रीमर"),
    ("live", "ਲਾਈਵ ਲਾਇਵ", "लाइव"),
    ("Roblox", "ਰੋਬਲੌਕਸ ਰੋਬਲਾਕਸ ਰੋਬਲੋਕਸ ਰੌਬਲੌਕਸ", "रोब्लॉक्स रोबलॉक्स रोब्लोक्स"),
    ("Slendrina", "ਸਲੈਂਡਰੀਨਾ ਸਲੇਂਡਰੀਨਾ ਸਲੈਂਡ੍ਰੀਨਾ ਸਲੇੈਂਡਨਾ ਸਲੈਂਡਨਾ ਸਲੈਂਡਰਿਨਾ", "स्लेंड्रिना स्लेंडरीना स्लेंड्रीना स्लंडीना स्लंडना स्लडीना स्लंड्रीना सलेंड्रिना"),
    ("shotgun", "ਸ਼ਾਟਗਨ ਸ਼ੌਟਗਨ", "शॉटगन"),
    ("button", "ਬਟਨ", "बटन"),
    ("white", "ਵਾਈਟ ਵ੍ਹਾਈਟ ਵਾਇਟ", "व्हाइट वाइट"),
    ("trap", "ਟ੍ਰੈਪ ਟਰੈਪ", "ट्रैप ट्रेप"),
    ("monster", "ਮੌਨਸਟਰ ਮੋਨਸਟਰ ਮਾਨਸਟਰ", "मॉन्स्टर मोन्स्टर मॉनस्टर"),
    ("confirm", "ਕਨਫਰਮ ਕੋਂਫਿਰਮ ਕਨਫ਼ਰਮ", "कन्फर्म कॉनफर्म कॉनफ्र्म"),
    ("wrong", "ਰੌਂਗ", "रॉन्ग"),
    ("granny", "ਗਰੈਨੀ ਗ੍ਰੈਨੀ ਗਰੇਨੀ", "ग्रैनी ग्रेनी ग्रैनि"),
    ("grandpa", "ਗ੍ਰੈਂਡਪਾ ਗਰੈਂਡਪਾ", "ग्रैंडपा"),
    ("Minecraft", "ਮਾਈਨਕ੍ਰਾਫਟ ਮਾਇਨਕ੍ਰਾਫਟ", "माइनक्राफ्ट"),
    ("lock", "ਲੌਕ ਲਾਕ", "लॉक"),
    ("hammer", "ਹੈਮਰ", "हैमर"),
    ("gun", "ਗੰਨ", "गन"),
    ("shot", "ਸ਼ਾਟ ਸ਼ੌਟ", "शॉट"),
    ("headshot", "ਹੈੱਡਸ਼ਾਟ ਹੈਡਸ਼ਾਟ", "हेडशॉट"),
    ("player", "ਪਲੇਅਰ ਪਲੇਯਰ", "प्लेयर"),
    ("team", "ਟੀਮ", "टीम"),
    ("level", "ਲੈਵਲ ਲੇਵਲ", "लेवल"),
    ("map", "ਮੈਪ", "मैप"),
    ("server", "ਸਰਵਰ", "सर्वर"),
    ("lobby", "ਲੌਬੀ ਲਾਬੀ", "लॉबी"),
    ("update", "ਅਪਡੇਟ ਅੱਪਡੇਟ", "अपडेट"),
    ("setting", "ਸੈਟਿੰਗ ਸੈਟਿੰਗ", "सेटिंग"),
    ("settings", "ਸੈਟਿੰਗਜ਼ ਸੈਟਿੰਗਸ", "सेटिंग्स"),
    ("menu", "ਮੀਨੂ", "मेन्यू मेनू"),
    ("load", "ਲੋਡ", "लोड"),
    ("loading", "ਲੋਡਿੰਗ", "लोडिंग"),
    ("lag", "ਲੈਗ", "लैग"),
    ("internet", "ਇੰਟਰਨੈੱਟ ਇੰਟਰਨੈਟ", "इंटरनेट"),
    ("mobile", "ਮੋਬਾਈਲ ਮੋਬਾਇਲ", "मोबाइल मोबाईल"),
    ("phone", "ਫੋਨ ਫ਼ੋਨ", "फोन फ़ोन"),
    ("laptop", "ਲੈਪਟਾਪ ਲੈਪਟੌਪ", "लैपटॉप"),
    ("computer", "ਕੰਪਿਊਟਰ ਕੰਪਿਯੂਟਰ", "कंप्यूटर कम्प्यूटर"),
    ("camera", "ਕੈਮਰਾ", "कैमरा"),
    ("mic", "ਮਾਈਕ", "माइक"),
    ("sound", "ਸਾਊਂਡ", "साउंड"),
    ("screen", "ਸਕ੍ਰੀਨ ਸਕਰੀਨ", "स्क्रीन"),
    ("channel", "", "चैनल"),
    ("video", "", "वीडियो विडियो"),
    ("clip", "", "क्लिप"),
    ("subscribe", "", "सब्सक्राइब"),
    ("subscriber", "ਸਬਸਕ੍ਰਾਈਬਰ", "सब्सक्राइबर"),
    ("like", "", "लाइक"),
    ("comment", "ਕਮੈਂਟ ਕੁਮੈਂਟ ਕੋਮੈਂਟ", "कमेंट कॉमेंट"),
    ("share", "ਸ਼ੇਅਰ", "शेयर"),
    ("chat", "ਚੈਟ", "चैट"),
    ("reply", "ਰਿਪਲਾਈ", "रिप्लाई"),
    ("super", "ਸੁਪਰ", "सुपर"),
    ("guys", "ਗਾਈਜ਼ ਗਾਇਜ਼", "गाइस गाइज़ गाइज"),
    ("bro", "ਬ੍ਰੋ", "ब्रो"),
    ("sorry", "ਸੌਰੀ ਸੋਰੀ", "सॉरी"),
    ("please", "ਪਲੀਜ਼ ਪਲੀਜ", "प्लीज़ प्लीज"),
    ("thank", "ਥੈਂਕ", "थैंक"),
    ("thanks", "ਥੈਂਕਸ", "थैंक्स"),
    ("hello", "ਹੈਲੋ", "हेलो हैलो"),
    ("okay", "ਓਕੇ", "ओके"),
    ("time", "ਟਾਈਮ ਟਾਇਮ", "टाइम"),
    ("minute", "ਮਿੰਟ", "मिनट"),
    ("start", "ਸਟਾਰਟ", "स्टार्ट"),
    ("stop", "ਸਟਾਪ", "स्टॉप"),
    ("help", "ਹੈਲਪ ਹੈਲਪ", "हेल्प"),
    ("hide", "ਹਾਈਡ", "हाइड"),
    ("escape", "ਇਸਕੇਪ ਐਸਕੇਪ", "एस्केप"),
    ("horror", "ਹੌਰਰ ਹਾਰਰ", "हॉरर"),
    ("ghost", "ਗੋਸਟ", "घोस्ट"),
    ("challenge", "ਚੈਲੰਜ ਚੈਲੇਂਜ", "चैलेंज"),
    ("funny", "ਫਨੀ", "फनी"),
    ("prank", "ਪ੍ਰੈਂਕ", "प्रैंक"),
    ("new", "ਨਿਊ", "न्यू"),
    ("next", "ਨੈਕਸਟ", "नेक्स्ट"),
    ("win", "ਵਿਨ", "विन"),
    ("kill", "ਕਿੱਲ", "किल"),
    ("car", "ਕਾਰ", "कार"),
    ("room", "ਰੂਮ", "रूम"),
    ("bed", "ਬੈੱਡ ਬੈਡ", "बेड"),
    ("Christmas", "ਕ੍ਰਿਸਮਸ ਕ੍ਰਿਸਮਿਸ", "क्रिसमस"),
    ("special", "ਸਪੈਸ਼ਲ", "स्पेशल"),
    ("YouTube", "ਯੂਟਿਊਬ ਯੂਟਯੂਬ", "यूट्यूब"),
    ("Instagram", "ਇੰਸਟਾਗ੍ਰਾਮ", "इंस्टाग्राम"),
    ("TikTok", "ਟਿਕਟੌਕ ਟਿਕਟਾਕ", "टिकटॉक"),
    ("Discord", "ਡਿਸਕੌਰਡ ਡਿਸਕਾਰਡ", "डिस्कॉर्ड"),
    # (more of what her streams are full of, in all the ways the speech model hears it)
    ("Grandpa", "ਗ੍ਰੈਂਡਪਾ", "ग्रैंडपा ग्रैडपा ग्रेडपा ग्रडपा ग्रैडबा ग्रैंडबा ग्रडबा"),
    ("granny", "ਗ੍ਰੈਨੀ", "ग्रैनी ग्रहनी ग्रनी ग्रहणी ग्रेनी"),
    ("Slendrina", "ਸਲੈਂਡਰੀਨਾ", "सिलेंडरीना सिलडरीना सर्डीना स्टंटीना स्लैंडरीना स्लंडरीना स्लंडिना स्लडना सिलेंडरिना"),
    ("shotgun", "ਸ਼ਾਟਗਨ", "शॉर्टगन शॉर्टगर"),
    ("trap", "ਟ੍ਰੈਪ", "ट्रप"),
    ("white", "ਵਾਈਟ", "वइट वैइट"),
    ("button", "ਬਟਨ", "बडन बेटन"),
    ("teddy", "ਟੈਡੀ", "टैडी टेडी"),
    ("teddybear", "ਟੈਡੀਬੀਅਰ", "टैडीबर टेडीबर टैडीबियर टैडबियर टैडीवियर टेडीबियर"),
    ("escape", "ਐਸਕੇਪ", "स्केप स्केपे स्कपे एस्केप"),
    ("weapon", "ਵੈਪਨ", "वेपन वपन वैपन वापन बपन व्यापन"),
    ("welcome", "ਵੈਲਕਮ", "वेलकम"),
    ("code", "ਕੋਡ", "कोड"),
    ("right", "ਰਾਈਟ", "राइट"),
    ("left", "ਲੈਫਟ", "लेफ्ट"),
    ("Santa", "ਸੈਂਟਾ", "सेंटा संटा सैंटा"),
    ("Claus", "ਕਲਾਜ਼", "क्लॉस"),
    ("check", "ਚੈੱਕ", "चेक"),
    ("speed", "ਸਪੀਡ", "स्पीड"),
    ("part", "ਪਾਰਟ", "पार्ट"),
    ("gift", "ਗਿਫ਼ਟ", "गिफ्ट"),
    ("kitchen", "ਕਿਚਨ", "किचन"),
    ("lift", "ਲਿਫ਼ਟ", "लिफ्ट"),
    ("photo", "ਫੋਟੋ", "फोटो"),
    ("robot", "ਰੋਬੋਟ", "रोबोट"),
    ("box", "ਬਾਕਸ", "बॉक्स"),
    ("water", "ਵਾਟਰ", "वाटर"),
    ("tree", "ਟ੍ਰੀ", "ट्री"),
    ("ready", "ਰੈਡੀ", "रेडी"),
    ("painting", "ਪੇਂਟਿੰਗ", "पेंटिंग"),
    ("gas", "ਗੈਸ", "गैस"),
    ("guys", "ਗਾਈਜ਼", "गुइस गाइज"),
    ("problem", "ਪ੍ਰੌਬਲਮ", "प्रॉब्लम"),
    ("joining", "ਜੁਆਇਨਿੰਗ", "जॉइनिंग"),
    ("scene", "ਸੀਨ", "सीन"),
    ("mousetrap", "ਮਾਊਸਟ੍ਰੈਪ", "माउसट्रेप माउसट्रैप"),
    ("smooth", "ਸਮੂਥ", "स्मूथ"),
    ("movie", "ਮੂਵੀ", "मूवी"),
    ("screw", "ਸਕ੍ਰੂ", "स्क्रू"),
    ("snow", "ਸਨੋ", "स्नो"),
    ("plan", "ਪਲਾਨ", "प्लान"),
    ("double", "ਡਬਲ", "डबल"),
    ("cross", "ਕਰਾਸ", "क्रॉस"),
    ("light", "ਲਾਈਟ", "लाइट"),
    ("thank", "ਥੈਂਕ", "थैंक"),
    ("you", "ਯੂ", "यू"),
    ("sorry", "ਸੌਰੀ", "सॉरी"),
    ("truck", "ਟਰੱਕ", "ट्रक"),
    ("important", "ਇੰਪੋਰਟੈਂਟ", "इम्पोर्टेंट इम्पोर्तंट"),
    ("irritating", "ਇਰੀਟੇਟਿੰਗ", "इरिटेटिंग एरिटेटिंग"),
    ("side", "ਸਾਈਡ", "साइड"),
    ("cute", "ਕਿਊਟ", "क्यूट"),
    ("let's", "ਲੈੱਟਸ", "लेट्स"),
    ("letter", "ਲੈਟਰ", "लेटर"),
    ("comment", "ਕਮੈਂਟ", "कमेंट"),
    ("bird", "ਬਰਡ", "बर्ड"),
    ("seed", "ਸੀਡ", "सीड"),
    ("cutter", "ਕਟਰ", "कटर"),
    ("connect", "", "कनेक्ट"),
    ("headphone", "", "हेडफोन हेडफ़ोन"),
    ("headphones", "", "हेडफोन्स"),
    ("never", "", "नेवर नवर"),
    ("hello", "", "हेलो हलो हैलो हेल्लो"),
    ("hi", "", "हाय"),
    ("welcome", "", "वेलकम वैलकम"),
    ("extreme", "", "एक्सट्रीम एक्स्ट्रीम"),
    ("gamer", "", "गेमर कीमर"),
    ("new", "", "न्यू"),
    ("life", "", "लाइफ लाइफ़"),
    ("okay", "", "ओके ओक"),
    ("no", "", "नो"),
    ("yes", "", "यस"),
    ("bye", "", "बाय"),
    ("good", "", "गुड"),
    ("morning", "", "मॉर्निंग"),
    ("night", "", "नाइट"),
    ("happy", "", "हैप्पी"),
    ("birthday", "", "बर्थडे"),
    ("love", "", "लव"),
    ("crazy", "", "क्रेज़ी"),
    ("boss", "", "बॉस"),
    ("zombie", "", "ज़ोंबी जॉम्बी"),
    ("ghost", "", "घोस्ट"),
    ("horror", "", "हॉरर"),
    ("scary", "", "स्केरी"),
    ("jump", "", "जंप जम्प"),
    ("fast", "", "फास्ट"),
    ("slow", "", "स्लो"),
    ("open", "", "ओपन"),
    ("close", "", "क्लोज़ क्लोज"),
    ("lock", "", "लॉक"),
    ("unlock", "", "अनलॉक"),
    ("safe", "", "सेफ सेफ़"),
    ("room", "", "रूम"),
    ("window", "", "विंडो"),
    ("bathroom", "", "बाथरूम"),
    ("table", "", "टेबल"),
    ("basement", "", "बेसमेंट"),
    ("cage", "", "केज"),
    ("hide", "", "हाइड"),
    ("run", "", "रन"),
    ("help", "", "हेल्प"),
    ("health", "", "हेल्थ"),
    ("hammer", "", "हैमर"),
    ("car", "", "कार"),
    ("engine", "", "इंजन"),
    ("battery", "", "बैटरी"),
    ("win", "", "विन"),
    ("lose", "", "लूज़"),
    ("dead", "", "डेड"),
    ("dance", "", "डांस"),
    ("funny", "", "फनी"),
    ("camera", "", "कैमरा"),
    ("next", "", "नेक्स्ट"),
    ("level", "", "लेवल"),
    ("start", "", "स्टार्ट"),
    ("stop", "", "स्टॉप"),
    ("end", "", "एंड"),
    ("try", "", "ट्राई ट्राय"),
    ("team", "", "टीम"),
    ("friend", "", "फ्रेंड"),
    ("friends", "", "फ्रेंड्स"),
    ("baby", "", "बेबी"),
    ("uncle", "", "अंकल"),
    ("aunty", "", "आंटी"),
    ("sir", "", "सर"),
    ("school", "", "स्कूल"),
    ("super", "", "सुपर"),
    ("nice", "", "नाइस"),
    ("wow", "", "वाओ"),
    ("gun", "", "गन"),
    ("bullet", "", "बुलेट"),
    ("sound", "", "साउंड"),
    ("mic", "", "माइक"),
    ("mute", "", "म्यूट"),
    ("screen", "", "स्क्रीन"),
    ("chat", "", "चैट"),
    ("member", "", "मेंबर"),
    ("members", "", "मेंबर्स"),
    ("subscriber", "", "सब्सक्राइबर"),
    ("subscribers", "", "सब्सक्राइबर्स"),
    ("channel", "", "चैनल"),
    ("stream", "", "स्ट्रीम"),
    ("roblox", "", "रोब्लॉक्स रोबलॉक्स"),
    ("minecraft", "", "माइनक्राफ्ट"),
    ("update", "", "अपडेट"),
    ("network", "", "नेटवर्क"),
    ("internet", "", "इंटरनेट"),
    ("phone", "", "फोन फ़ोन"),
    ("mobile", "", "मोबाइल"),
    ("laptop", "", "लैपटॉप"),
    ("computer", "", "कंप्यूटर"),
    ("spider", "", "स्पाइडर"),
    ("map", "", "मैप"),
    ("picture", "", "पिक्चर"),
    ("music", "", "म्यूजिक म्यूज़िक"),
    ("share", "", "शेयर"),
    ("follow", "", "फॉलो"),
    ("instagram", "", "इंस्टाग्राम"),
    ("shoot", "", "शूट"),
    ("shit", "", "शिट"),
    ("time", "", "टाइम"),
    ("line", "", "लाइन"),
    ("number", "", "नंबर"),
    ("second", "", "सेकंड"),
    ("minute", "", "मिनट"),
    ("last", "", "लास्ट"),
    ("first", "", "फर्स्ट"),
    ("best", "", "बेस्ट"),
    ("bad", "", "बैड"),
    ("big", "", "बिग"),
    ("real", "", "रियल"),
    ("noob", "", "नूब"),
    ("pro", "", "प्रो"),
    ("hacker", "", "हैकर"),
    ("skin", "", "स्किन"),
    ("power", "", "पावर"),
    ("double", "", "डबल"),
    ("solo", "", "सोलो"),
    ("easy", "", "ईज़ी ईजी"),
    ("hard", "", "हार्ड"),
    ("ready", "", "रेडी"),
    ("wait", "", "वेट"),
    ("please", "", "प्लीज़"),
    ("cake", "", "केक"),
    ("pink", "", "पिंक"),
    ("black", "", "ब्लैक"),
    ("red", "", "रेड"),
    ("blue", "", "ब्लू"),
    ("green", "", "ग्रीन"),
    ("yellow", "", "येलो"),
    ("color", "", "कलर"),
    ("style", "", "स्टाइल"),
    ("video", "", "वीडियो"),
    ("like", "", "लाइक"),
    ("live", "", "लाइव"),
    ("game", "", "गेम"),
    ("gameplay", "", "गेमप्ले"),
    ("player", "", "प्लेयर"),
    ("players", "", "प्लेयर्स"),
    ("bhoot", "", "भूत"),
    ("driver", "ਡਰਾਈਵਰ", "ड्राइवर ड्राइव"),
)
for _en, _pa, _hi in _MIXED_IN:
    for _w in _pa.split():
        _PA_WORDS.setdefault(_w, _en)
    for _w in _hi.split():
        _WORDS.setdefault(_w, _en)


_HINDI_RUN = r"[ऀ-ॿ]+"
_URDU_RUN = r"[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+"


def to_roman(text: str) -> str:
    """Every Hindi, Urdu and Punjabi word in the text spelled in Roman letters. Anything else is left exactly as it is."""
    text = text or ""
    if DEVANAGARI.search(text):
        text = re.sub(_HINDI_RUN, lambda m: _word(m.group(0)), text)
    if GURMUKHI.search(text):
        text = re.sub(r"[\u0A00-\u0A7F]+", lambda m: _punjabi_word(m.group(0)), text).replace("।", ".")
    if OTHER_SCRIPT.search(text):
        text = text.replace("،", ",").replace("؟", "?").replace("۔", ".")
        text = re.sub(_URDU_RUN, lambda m: _urdu_word(m.group(0)), text)
    if CYRILLIC.search(text):
        text = re.sub(r"[\u0400-\u04FF]+", lambda m: m.group(0) if _cyrillic_kept(m.group(0)) else _letters(m.group(0)),
                      text)
    if MORE_SCRIPTS.search(text):
        import unicodedata
        text = "".join(unicodedata.normalize("NFD", ch) if "\u0370" <= ch <= "\u03FF" or "\u1F00" <= ch <= "\u1FFF" else ch for ch in text)
        text = re.sub(r"[\uAC00-\uD7A3]+", lambda m: _korean(m.group(0)), text)
        text = unicodedata_nfc(re.sub(r"[\u0370-\u03FF\u0300-\u036F]+", lambda m: _letters(m.group(0)), text))
    return text


def unicodedata_nfc(s: str) -> str:
    import unicodedata
    return unicodedata.normalize("NFC", s)


def words(ws: list) -> list:
    """Caption words ({'w', 's', 'e'}) with any Hindi, Urdu or Punjabi in Roman letters. Timings are untouched."""
    return [dict(w, w=to_roman(w["w"])) if needs_roman(w.get("w", "")) else w for w in ws]
