"""Hindi speech as Punjabi captions, without any AI: मुझे मत बुलाना -> ਮੈਨੂੰ ਨਾ ਬੁਲਾਉਣਾ -> mainu na bulauna.

The two languages are so near that a sentence can be put over word by word: the same order, other little words (को/ਨੂੰ,
का/ਦਾ), other endings (करता/ਕਰਦਾ, करूँगी/ਕਰਾਂਗੀ) and some other words (बात/ਗੱਲ). The small models that run on a laptop are
bad at Punjabi: they hand the Hindi back, or change the meaning. This gives the same answer every time, takes no time,
sends nothing anywhere, and every word keeps its own moment in the captions.

Words nobody listed here keep their sound (names, English words, and what the speech model misheard)."""
import re
import unicodedata

from . import roman

# ---------------------------------------------------------------- words: Hindi, Punjabi, in English letters
# "_" is a space. The last part can be left out: then roman.py spells it.
_LIST = """
है ਹੈ hai|था ਸੀ si|थी ਸੀ si|थे ਸੀ si|थीं ਸੀ si|हो ਹੋ ho|हूं ਹਾਂ haan|हू ਹਾਂ haan|हु ਹਾਂ haan
को ਨੂੰ nu|का ਦਾ da|के ਦੇ de|की ਦੀ di|केे ਦੇ de|में ਵਿੱਚ vich|मे ਵਿੱਚ vich|ने ਨੇ ne|पे ਤੇ te|भी ਵੀ vi|ही ਹੀ hi|तो ਤਾਂ taan|ना ਨਾ na|न ਨਾ na|मत ਨਾ na
नहीं ਨਹੀਂ nahi|नही ਨਹੀਂ nahi|तक ਤੱਕ takk|साथ ਨਾਲ naal|पास ਕੋਲ kol|लिए ਲਈ layi|बिना ਬਿਨਾਂ bina|बगैर ਬਿਨਾਂ bina|बाद ਬਾਅਦ baad|पहले ਪਹਿਲਾਂ pehlan
बीच ਵਿਚਕਾਰ vichkar|अंदर ਅੰਦਰ andar|बाहर ਬਾਹਰ bahar|ऊपर ਉੱਤੇ utte|उपर ਉੱਤੇ utte|नीचे ਥੱਲੇ thalle|पीछे ਪਿੱਛੇ pichhe|आगे ਅੱਗੇ agge|सामने ਸਾਹਮਣੇ saamne
इधर ਇੱਧਰ idhar|उधर ਉੱਧਰ udhar|किधर ਕਿੱਧਰ kidhar|यहां ਇੱਥੇ ithe|यहा ਇੱਥੇ ithe|वहां ਉੱਥੇ uthe|वहा ਉੱਥੇ uthe|कहां ਕਿੱਥੇ kithe|जहां ਜਿੱਥੇ jithe|यहीं ਇੱਥੇ_ਹੀ ithe_hi|वहीं ਉੱਥੇ_ਹੀ uthe_hi
यही ਇਹੀ ehi|वही ਉਹੀ ohi|मैं ਮੈਂ main|मै ਮੈਂ main|मेैं ਮੈਂ main|मैंने ਮੈਂ main|मैने ਮੈਂ main|मुझे ਮੈਨੂੰ mainu|मुझको ਮੈਨੂੰ mainu|मुझसे ਮੇਰੇ_ਤੋਂ mere_ton|मुझ ਮੇਰੇ mere
मेरा ਮੇਰਾ mera|मेरे ਮੇਰੇ mere|मेरी ਮੇਰੀ meri|मेको ਮੈਨੂੰ mainu|हम ਅਸੀਂ asi|हमने ਅਸੀਂ asi|हमें ਸਾਨੂੰ saanu|हमे ਸਾਨੂੰ saanu|हमको ਸਾਨੂੰ saanu|हमसे ਸਾਡੇ_ਤੋਂ saade_ton
हमारा ਸਾਡਾ saada|हमारे ਸਾਡੇ saade|हमारी ਸਾਡੀ saadi|अपन ਆਪਾਂ aapan|तू ਤੂੰ tu|तूने ਤੂੰ tu|तुझे ਤੈਨੂੰ tainu|तुझको ਤੈਨੂੰ tainu|तुझसे ਤੇਰੇ_ਤੋਂ tere_ton|तेरा ਤੇਰਾ tera|तेरे ਤੇਰੇ tere|तेरी ਤੇਰੀ teri
तुम ਤੁਸੀਂ tusi|तुमने ਤੁਸੀਂ tusi|तुम्हें ਤੁਹਾਨੂੰ tuhanu|तुमको ਤੁਹਾਨੂੰ tuhanu|तुमसे ਤੁਹਾਡੇ_ਤੋਂ tuhade_ton|तुम्हारा ਤੁਹਾਡਾ tuhada|तुम्हारे ਤੁਹਾਡੇ tuhade|तुम्हारी ਤੁਹਾਡੀ tuhadi
आप ਤੁਸੀਂ tusi|आपने ਤੁਸੀਂ tusi|आपको ਤੁਹਾਨੂੰ tuhanu|आपसे ਤੁਹਾਡੇ_ਤੋਂ tuhade_ton|आपका ਤੁਹਾਡਾ tuhada|आपके ਤੁਹਾਡੇ tuhade|आपकी ਤੁਹਾਡੀ tuhadi
ये ਇਹ eh|यह ਇਹ eh|यहे ਇਹ eh|वो ਉਹ oh|वह ਉਹ oh|इसने ਇਹਨੇ ehne|उसने ਉਹਨੇ ohne|इसको ਇਹਨੂੰ ehnu|इसे ਇਹਨੂੰ ehnu|उसको ਉਹਨੂੰ ohnu|उसे ਉਹਨੂੰ ohnu|इससे ਇਹਦੇ_ਤੋਂ ehde_ton|उससे ਉਹਦੇ_ਤੋਂ ohde_ton
इसका ਇਹਦਾ ehda|इसके ਇਹਦੇ ehde|इसकी ਇਹਦੀ ehdi|उसका ਉਹਦਾ ohda|उसके ਉਹਦੇ ohde|उसकी ਉਹਦੀ ohdi|इसमें ਇਹਦੇ_ਵਿੱਚ ehde_vich|उसमें ਉਹਦੇ_ਵਿੱਚ ohde_vich|इसपे ਇਹਦੇ_ਤੇ ehde_te|उसपे ਉਹਦੇ_ਤੇ ohde_te|उसमे ਉਹਦੇ_ਵਿੱਚ ohde_vich|इसमे ਇਹਦੇ_ਵਿੱਚ ehde_vich|जरुर ਜ਼ਰੂਰ zaroor|अम्मा ਅੰਮਾ amma
इस ਇਸ is|उस ਉਸ us|इन ਇਹਨਾਂ ehna|उन ਉਹਨਾਂ ohna|इनको ਇਹਨਾਂ_ਨੂੰ ehna_nu|इन्हें ਇਹਨਾਂ_ਨੂੰ ehna_nu|उनको ਉਹਨਾਂ_ਨੂੰ ohna_nu|उन्हें ਉਹਨਾਂ_ਨੂੰ ohna_nu|इन्होंने ਇਹਨਾਂ_ਨੇ ehna_ne|उन्होंने ਉਹਨਾਂ_ਨੇ ohna_ne
इनका ਇਹਨਾਂ_ਦਾ ehna_da|इनके ਇਹਨਾਂ_ਦੇ ehna_de|इनकी ਇਹਨਾਂ_ਦੀ ehna_di|उनका ਉਹਨਾਂ_ਦਾ ohna_da|उनके ਉਹਨਾਂ_ਦੇ ohna_de|उनकी ਉਹਨਾਂ_ਦੀ ohna_di|इनसे ਇਹਨਾਂ_ਤੋਂ ehna_ton|उनसे ਉਹਨਾਂ_ਤੋਂ ohna_ton
कौन ਕੌਣ kaun|कोई ਕੋਈ koi|किसने ਕੀਹਨੇ kihne|किसको ਕੀਹਨੂੰ kihnu|किसे ਕੀਹਨੂੰ kihnu|किसका ਕੀਹਦਾ kihda|किसके ਕੀਹਦੇ kihde|किसकी ਕੀਹਦੀ kihdi|किसी ਕਿਸੇ kise|किस ਕਿਸ kis|क्या ਕੀ ki|क्यों ਕਿਉਂ kyon|क्यूं ਕਿਉਂ kyon|क्योंकि ਕਿਉਂਕਿ kyonki
कैसे ਕਿਵੇਂ kiven|कैसा ਕਿਹੋ_ਜਿਹਾ kiho_jeha|कैसी ਕਿਹੋ_ਜਿਹੀ kiho_jehi|कब ਕਦੋਂ kadon|कितना ਕਿੰਨਾ kinna|कितने ਕਿੰਨੇ kinne|कितनी ਕਿੰਨੀ kinni|इतना ਇੰਨਾ inna|इतने ਇੰਨੇ inne|इतनी ਇੰਨੀ inni|उतना ਉੰਨਾ unna
जो ਜੋ jo|जब ਜਦੋਂ jadon|तब ਉਦੋਂ udon|अब ਹੁਣ hun|अभी ਹੁਣੇ hune|कभी ਕਦੇ kade|आज ਅੱਜ ajj|कल ਕੱਲ੍ਹ kall|फिर ਫਿਰ fir|ऐसे ਇਵੇਂ iven|वैसे ਉਂਝ unjh|ऐसा ਇਹੋ_ਜਿਹਾ eho_jeha|ऐसी ਇਹੋ_ਜਿਹੀ eho_jehi|जैसे ਜਿਵੇਂ jiven|जैसा ਜਿਹਾ jeha|जैसी ਜਿਹੀ jehi
सब ਸਭ sab|सभी ਸਾਰੇ saare|सबको ਸਾਰਿਆਂ_ਨੂੰ saareyan_nu|सबने ਸਾਰਿਆਂ_ਨੇ saareyan_ne|सबसे ਸਭ_ਤੋਂ sab_ton|सबके ਸਾਰਿਆਂ_ਦੇ saareyan_de|सबका ਸਾਰਿਆਂ_ਦਾ saareyan_da|सबकी ਸਾਰਿਆਂ_ਦੀ saareyan_di|सारे ਸਾਰੇ saare|सारा ਸਾਰਾ saara|सारी ਸਾਰੀ saari
कुछ ਕੁਝ kujh|बहुत ਬਹੁਤ bahut|बहुते ਬਹੁਤ bahut|ज्यादा ਜ਼ਿਆਦਾ zyada|थोड़ा ਥੋੜ੍ਹਾ thoda|थोड़ी ਥੋੜ੍ਹੀ thodi|थोड़े ਥੋੜ੍ਹੇ thode|एक ਇੱਕ ik|दोनों ਦੋਵੇਂ doven|तीन ਤਿੰਨ tin|चार ਚਾਰ chaar|पांच ਪੰਜ panj|छह ਛੇ chhe|सात ਸੱਤ satt|आठ ਅੱਠ atth|नौ ਨੌਂ naun|दस ਦਸ das|बीस ਵੀਹ veeh|तीस ਤੀਹ teeh
पूरा ਪੂਰਾ poora|पूरे ਪੂਰੇ poore|पूरी ਪੂਰੀ poori|बस ਬੱਸ bas|हां ਹਾਂ haan|हा ਹਾਂ haan|और ਤੇ te|या ਜਾਂ jaan|लेकिन ਪਰ par|मगर ਪਰ par|अगर ਜੇ je|कि ਕਿ ki|ताकि ਤਾਂ_ਜੋ taan_jo|मतलब ਮਤਲਬ matlab|शायद ਸ਼ਾਇਦ shayad
वाला ਵਾਲਾ wala|वाले ਵਾਲੇ wale|वाली ਵਾਲੀ wali|वालों ਵਾਲਿਆਂ waleyan|चाहिए ਚਾਹੀਦਾ chahida|यार ਯਾਰ yaar|भाई ਭਾਈ bhai|भई ਭਾਈ bhai|भैया ਵੀਰੇ veere|भईया ਵੀਰੇ veere|अरे ਓਏ oye|अबे ਓਏ oye|ओरे ਓਏ oye|औरे ਓਏ oye|ओए ਓਏ oye|ओय ਓਏ oye|हे ਓਏ oye
दोस्त ਦੋਸਤ dost|दोस्तों ਦੋਸਤੋ dosto|दोस्तो ਦੋਸਤੋ dosto|लोग ਲੋਕ lok|लोगों ਲੋਕਾਂ lokan|बाप ਪਿਓ pyo|मां ਮਾਂ maa|बेटा ਪੁੱਤ putt|बेटे ਪੁੱਤ putt|बेटी ਧੀ dhee|बच्चा ਬੱਚਾ baccha|बच्चे ਬੱਚੇ bacche|बच्चों ਬੱਚਿਆਂ baccheyan|भाइयों ਭਰਾਵੋ bharavo
बुढ़िया ਬੁੱਢੀ buddhi|बुढिया ਬੁੱਢੀ buddhi|बुड्ढी ਬੁੱਢੀ buddhi|बुड्डी ਬੁੱਢੀ buddhi|बूड्डी ਬੁੱਢੀ buddhi|बूढ़ी ਬੁੱਢੀ buddhi|बुड्ढा ਬੁੱਢਾ buddha|बुड्डा ਬੁੱਢਾ buddha|बूढ़ा ਬੁੱਢਾ buddha|बुड्ढे ਬੁੱਢੇ buddhe|बुड्डे ਬੁੱਢੇ buddhe|बूढ़े ਬੁੱਢੇ buddhe|बुढ्ढे ਬੁੱਢੇ buddhe|बुड्ढ़े ਬੁੱਢੇ buddhe
दादी ਦਾਦੀ dadi|दादा ਦਾਦਾ dada|मम्मी ਮੰਮੀ mummy|दीदी ਦੀਦੀ didi|दाई ਦਾਈ dai|साहब ਸਾਹਿਬ sahib|लड़की ਕੁੜੀ kudi|लड़का ਮੁੰਡਾ munda|लड़के ਮੁੰਡੇ munde|आदमी ਬੰਦਾ banda|औरत ਔਰਤ aurat|नाना ਨਾਨਾ nana
दरवाजा ਦਰਵਾਜ਼ਾ darvaza|दरवाजे ਦਰਵਾਜ਼ੇ darvaze|घर ਘਰ ghar|कमरा ਕਮਰਾ kamra|कमरे ਕਮਰੇ kamre|चाबी ਚਾਬੀ chaabi|चाभी ਚਾਬੀ chaabi|बंदूक ਬੰਦੂਕ bandook|गोली ਗੋਲੀ goli|गोलियां ਗੋਲੀਆਂ goliyan|मौत ਮੌਤ maut|पता ਪਤਾ pata|बात ਗੱਲ gall|बॉत ਗੱਲ gall|बातें ਗੱਲਾਂ gallan
काम ਕੰਮ kamm|नाम ਨਾਂ naan|नाक ਨੱਕ nakk|हाथ ਹੱਥ hath|मुंह ਮੂੰਹ munh|मुह ਮੂੰਹ munh|मुंही ਮੂੰਹ munh|आंख ਅੱਖ akh|आंखें ਅੱਖਾਂ akhan|आंखों ਅੱਖਾਂ akhan|सिर ਸਿਰ sir|पैर ਪੈਰ pair|पांव ਪੈਰ pair|खून ਖ਼ੂਨ khoon|जान ਜਾਨ jaan|जगह ਥਾਂ thaan|रास्ता ਰਾਹ raah|रास्ते ਰਾਹ raah
चीज ਚੀਜ਼ cheez|आवाज ਆਵਾਜ਼ awaaz|शोर ਰੌਲਾ raula|तोहफा ਤੋਹਫ਼ਾ tohfa|सामान ਸਮਾਨ samaan|समय ਟਾਈਮ time|दिन ਦਿਨ din|रात ਰਾਤ raat|साल ਸਾਲ saal|पैसा ਪੈਸਾ paisa|पैसे ਪੈਸੇ paise|गाड़ी ਗੱਡੀ gaddi|पानी ਪਾਣੀ paani|मकड़ी ਮੱਕੜੀ makkdi|मकड़िया ਮੱਕੜੀਆਂ makkdiyan|मकड़ियां ਮੱਕੜੀਆਂ makkdiyan
चूहे ਚੂਹੇ choohe|चूहा ਚੂਹਾ chooha|कौवा ਕਾਂ kaan|कौआ ਕਾਂ kaan|कव्वा ਕਾਂ kaan|कव्वे ਕਾਂ kaan|कौवे ਕਾਂ kaan|सीढ़ी ਪੌੜੀ paudi|थप्पड़ ਥੱਪੜ thappad|चमाटे ਚਪੇੜਾਂ chapedan|चमाठे ਚਪੇੜਾਂ chapedan|चमाटा ਚਪੇੜ chaped|मुश्किल ਮੁਸ਼ਕਲ mushkal|दिक्कत ਦਿੱਕਤ dikkat
जल्दी ਛੇਤੀ chheti|जोर ਜ਼ੋਰ zor|ठीक ਠੀਕ theek|अच्छा ਅੱਛਾ accha|अच्छी ਵਧੀਆ vadhiya|अच्छे ਵਧੀਆ vadhiya|बढ़िया ਵਧੀਆ vadhiya|बड़ा ਵੱਡਾ vadda|बड़े ਵੱਡੇ vadde|बडे ਵੱਡੇ vadde|बड़ी ਵੱਡੀ vaddi|छोटा ਛੋਟਾ chhota|छोटी ਛੋਟੀ chhoti|छोटे ਛੋਟੇ chhote
नया ਨਵਾਂ navan|नई ਨਵੀਂ navin|नए ਨਵੇਂ naven|पुराना ਪੁਰਾਣਾ purana|गंदा ਗੰਦਾ ganda|गंदी ਗੰਦੀ gandi|सही ਸਹੀ sahi|गलत ਗ਼ਲਤ galat|गलती ਗ਼ਲਤੀ galti|माफ ਮਾਫ਼ maaf|खतरनाक ਖ਼ਤਰਨਾਕ khatarnaak|अकेला ਇਕੱਲਾ ikalla|अकेली ਇਕੱਲੀ ikalli|अकेले ਇਕੱਲੇ ikalle
दूसरा ਦੂਜਾ dooja|दूसरी ਦੂਜੀ dooji|दूसरे ਦੂਜੇ dooje|पहला ਪਹਿਲਾ pehla|पहली ਪਹਿਲੀ pehli|तीसरा ਤੀਜਾ teeja|आखिरी ਆਖ਼ਰੀ aakhri|तरफ ਪਾਸੇ paase|तरह ਤਰ੍ਹਾਂ tarah|जरूरत ਲੋੜ lod|जरूत ਲੋੜ lod|जरूर ਜ਼ਰੂਰ zaroor|बिल्कुल ਬਿਲਕੁਲ bilkul|सच ਸੱਚ sach|सच्ची ਸੱਚੀ sacchi|झूठ ਝੂਠ jhooth
पक्का ਪੱਕਾ pakka|पक्की ਪੱਕੀ pakki|प्यार ਪਿਆਰ pyaar|प्यारे ਪਿਆਰੇ pyaare|प्यारी ਪਿਆਰੀ pyaari|डर ਡਰ dar|शर्म ਸ਼ਰਮ sharam|मजा ਮਜ਼ਾ maza|मजे ਮਜ਼ੇ maze|जिंदगी ਜ਼ਿੰਦਗੀ zindagi|जिंदा ਜਿਉਂਦਾ jyonda|बंद ਬੰਦ band|खत्म ਖ਼ਤਮ khatam|शुरू ਸ਼ੁਰੂ shuru|याद ਯਾਦ yaad|हमेशा ਹਮੇਸ਼ਾ hamesha
धीरे ਹੌਲੀ hauli|तेज ਤੇਜ਼ tez|अपना ਆਪਣਾ apna|अपने ਆਪਣੇ apne|अपनी ਆਪਣੀ apni|बाकी ਬਾਕੀ baaki|हाल ਹਾਲ haal|तांडव ਤਾਂਡਵ taandav|ताडव ਤਾਂਡਵ taandav|तांडब ਤਾਂਡਵ taandav|बेचारी ਵਿਚਾਰੀ vichari|बेचारा ਵਿਚਾਰਾ vichara|पागल ਪਾਗਲ paagal|जादू ਜਾਦੂ jaadu|वाह ਵਾਹ wah|शौक ਸ਼ੌਕ shauk
लाडले ਲਾਡਲੇ laadle|साला ਸਾਲਾ saala|जी ਜੀ ji|न ਨਾ na|आया ਆਇਆ aaya|आई ਆਈ aayi|आए ਆਏ aaye|आता ਆਉਂਦਾ aunda|आती ਆਉਂਦੀ aundi|आते ਆਉਂਦੇ aunde|आना ਆਉਣਾ auna|आनी ਆਉਣੀ auni|आने ਆਉਣ aun|आऊं ਆਵਾਂ aavan|आऊंगा ਆਵਾਂਗਾ aavanga|आऊंगी ਆਵਾਂਗੀ aavangi|आएगा ਆਵੇਗਾ aavega|आएगी ਆਵੇਗੀ aavegi|आएं ਆਈਏ aaiye|आजा ਆ_ਜਾ aa_ja|आजाओ ਆ_ਜਾਓ aa_jao|आजओ ਆ_ਜਾਓ aa_jao
जाता ਜਾਂਦਾ jaanda|जाती ਜਾਂਦੀ jaandi|जाते ਜਾਂਦੇ jaande|जाना ਜਾਣਾ jaana|जानी ਜਾਣੀ jaani|जाने ਜਾਣ jaan|जाए ਜਾਵੇ jaave|जाएं ਜਾਈਏ jaiye|जाऊं ਜਾਵਾਂ jaavan|जाऊ ਜਾਵਾਂ jaavan|जाऊंगा ਜਾਵਾਂਗਾ jaavanga|जाऊंगी ਜਾਵਾਂਗੀ jaavangi|जाएगा ਜਾਵੇਗਾ jaavega|जाएेगा ਜਾਵੇਗਾ jaavega|जाएगी ਜਾਵੇਗੀ jaavegi|गया ਗਿਆ gaya|गए ਗਏ gaye|गई ਗਈ gayi|गयाओ ਗਿਆ gaya|जाओगे ਜਾਓਗੇ jaaoge|जाओ ਜਾਓ jaao
होता ਹੁੰਦਾ hunda|होती ਹੁੰਦੀ hundi|होते ਹੁੰਦੇ hunde|होना ਹੋਣਾ hona|होने ਹੋਣ hon|होनी ਹੋਣੀ honi|होगा ਹੋਵੇਗਾ hovega|होगी ਹੋਵੇਗੀ hovegi|होंगे ਹੋਣਗੇ honge|हुआ ਹੋਇਆ hoya|हुई ਹੋਈ hoyi|हई ਹੋਈ hoyi|हुए ਹੋਏ hoye
देता ਦਿੰਦਾ dinda|देती ਦਿੰਦੀ dindi|देते ਦਿੰਦੇ dinde|देना ਦੇਣਾ dena|देनी ਦੇਣੀ deni|देने ਦੇਣ den|दूं ਦੇਵਾਂ devan|दूंगा ਦੇਵਾਂਗਾ devanga|दूंगी ਦੇਵਾਂਗੀ devangi|देगा ਦੇਵੇਗਾ devega|देगी ਦੇਵੇਗੀ devegi|दोगे ਦਿਓਗੇ deoge|दिया ਦਿੱਤਾ ditta|दिए ਦਿੱਤੇ ditte|दी ਦਿੱਤੀ ditti|दें ਦੇਈਏ deiye|दे ਦੇ de|दीजिए ਦਿਓ deo
लेता ਲੈਂਦਾ lainda|लेती ਲੈਂਦੀ laindi|लेते ਲੈਂਦੇ lainde|लेना ਲੈਣਾ laina|लेनी ਲੈਣੀ laini|लेने ਲੈਣ lain|लो ਲਓ lao|लूं ਲਵਾਂ lavan|लूंगा ਲਵਾਂਗਾ lavanga|लूंगी ਲਵਾਂਗੀ lavangi|लेगा ਲਵੇਗਾ lavega|लेगी ਲਵੇਗੀ lavegi|लोगे ਲਓਗੇ laoge|लिया ਲਿਆ leya|ली ਲਈ layi|लें ਲਈਏ laiye|ले ਲੈ lai|लेके ਲੈ_ਕੇ lai_ke|लेकर ਲੈ_ਕੇ lai_ke|लीजिए ਲਓ lao
किया ਕੀਤਾ keeta|किए ਕੀਤੇ keete|कीजिए ਕਰੋ karo|कहता ਕਹਿੰਦਾ kehnda|कहती ਕਹਿੰਦੀ kehndi|कहते ਕਹਿੰਦੇ kehnde|कहना ਕਹਿਣਾ kehna|कहने ਕਹਿਣ kehn|कहनी ਕਹਿਣੀ kehni|कहा ਕਿਹਾ keha|कह ਕਹਿ keh|कहो ਕਹੋ kaho|कही ਕਹੀ kahi|कहूं ਕਹਾਂ kahan|कहेगा ਕਹੇਗਾ kahega|कहे ਕਹੇ kahe
रहता ਰਹਿੰਦਾ rehnda|रहती ਰਹਿੰਦੀ rehndi|रहते ਰਹਿੰਦੇ rehnde|रहना ਰਹਿਣਾ rehna|रहने ਰਹਿਣ rehn|रहा ਰਿਹਾ reha|रहे ਰਹੇ rahe|रही ਰਹੀ rahi|रह ਰਹਿ reh|रहो ਰਹੋ raho|रहेो ਰਹੋ raho|रहूंगा ਰਹਾਂਗਾ rahanga|रहूंगी ਰਹਾਂਗੀ rahangi|रहेगा ਰਹੇਗਾ rahega|रहेगी ਰਹੇਗੀ rahegi
पड़ेगा ਪਵੇਗਾ pavega|पडेगा ਪਵੇਗਾ pavega|पड़ेगी ਪਵੇਗੀ pavegi|पड़ता ਪੈਂਦਾ painda|पड़ती ਪੈਂਦੀ paindi|पड़ते ਪੈਂਦੇ painde|पड़ा ਪਿਆ peya|पड़ी ਪਈ payi|पड़े ਪਏ paye|पड़ना ਪੈਣਾ paina|खाया ਖਾਧਾ khaadha|खाई ਖਾਧੀ khaadhi|पिया ਪੀਤਾ peeta|गवा ਗੁਆ gua|पड़ेंगे ਪੈਣਗੇ painge|जाएगे ਜਾਵਾਂਗੇ jaavange|बलाया ਬੁਲਾਇਆ bulaya|दू ਦੇਵਾਂ devan|गय ਗਿਆ gaya|खड़ा ਖੜ੍ਹਾ khada|खड़ी ਖੜ੍ਹੀ khadi|खड़े ਖੜ੍ਹੇ khade|चुका ਚੁੱਕਾ chukka|चुके ਚੁੱਕੇ chukke|चुकी ਚੁੱਕੀ chukki
सवर ਸੂਰ soor|सुवर ਸੂਰ soor|सूअर ਸੂਰ soor|जरा ਜ਼ਰਾ zara|देर ਦੇਰ der|धूम ਧੂਮ dhoom|धुम ਧੂਮ dhoom|एकदम ਇੱਕਦਮ ikdam|बार ਵਾਰ vaar|तरीका ਤਰੀਕਾ tareeka|फायदा ਫ਼ਾਇਦਾ faayda|जबरदस्त ਜ਼ਬਰਦਸਤ zabardast|बतमीज ਬਦਤਮੀਜ਼ badtameez|बदतमीज ਬਦਤਮੀਜ਼ badtameez|बाल ਵਾਲ vaal|हर ਹਰ har|तीनों ਤਿੰਨੇ tinne
खराब ਖ਼ਰਾਬ kharaab|यानी ਯਾਨੀ yaani|कोशिश ਕੋਸ਼ਿਸ਼ koshish|हिस्सा ਹਿੱਸਾ hissa|पहाड़ ਪਹਾੜ pahaad|अगला ਅਗਲਾ agla|चीजें ਚੀਜ਼ਾਂ cheezan|यकीन ਯਕੀਨ yakeen|इलाज ਇਲਾਜ ilaaj|शरम ਸ਼ਰਮ sharam|इसलिए ਇਸ_ਲਈ is_layi|रोटी ਰੋਟੀ roti|धक्का ਧੱਕਾ dhakka|नजरों ਨਜ਼ਰਾਂ nazran|मुंडी ਧੌਣ dhaun|वला ਵਾਲਾ wala|तुम्हे ਤੁਹਾਨੂੰ tuhanu|बुडढे ਬੁੱਢੇ buddhe
कुल्फी ਕੁਲਫ਼ੀ kulfi|झूठी ਝੂਠੀ jhoothi|फेर ਫਿਰ fir|नहींा ਨਹੀਂ nahi|भाईे ਭਾਈ bhai|केसे ਕਿਵੇਂ kiven|बताओ ਦੱਸੋ dasso|मरजा ਮਰ_ਜਾ mar_ja|हठजा ਹਟ_ਜਾ hat_ja|हटजा ਹਟ_ਜਾ hat_ja|भगो ਭੱਜੋ bhajjo|चालो ਚਲੋ chalo
"""
# several words together: Hindi | what each of them becomes ("-" for nothing: its time goes to the one before)
_TOGETHER = """
अरे बाप रे|ਹਾਏ:haaye ਓ:o ਰੱਬਾ:rabba
अरे पाप रे|ਹਾਏ:haaye ਓ:o ਰੱਬਾ:rabba
अरे बाब रे|ਹਾਏ:haaye ਓ:o ਰੱਬਾ:rabba
बाप रे|ਹਾਏ:haaye ਰੱਬਾ:rabba
पाप रे|ਹਾਏ:haaye ਰੱਬਾ:rabba
के लिए|ਲਈ:layi -
के साथ|ਦੇ:de ਨਾਲ:naal
के पास|ਦੇ:de ਕੋਲ:kol
की तरह|ਵਾਂਗ:vaang -
के बारे में|ਬਾਰੇ:baare - -
के बाद|ਤੋਂ:ton ਬਾਅਦ:baad
से पहले|ਤੋਂ:ton ਪਹਿਲਾਂ:pehlan
तुम लोग|ਤੁਸੀਂ:tusi ਸਾਰੇ:saare
आप लोग|ਤੁਸੀਂ:tusi ਸਾਰੇ:saare
हम लोग|ਅਸੀਂ:asi -
जल्दी से|ਛੇਤੀ:chheti ਨਾਲ:naal
जोर से|ਜ਼ੋਰ:zor ਨਾਲ:naal
प्यार से|ਪਿਆਰ:pyaar ਨਾਲ:naal
आराम से|ਆਰਾਮ:araam ਨਾਲ:naal
ध्यान से|ਧਿਆਨ:dhyaan ਨਾਲ:naal
तेजी से|ਤੇਜ਼ੀ:tezi ਨਾਲ:naal
हाथ से|ਹੱਥ:hath ਨਾਲ:naal
साथ में|ਨਾਲ:naal -
यहां से|ਇੱਥੋਂ:ithon -
यहा से|ਇੱਥੋਂ:ithon -
वहां से|ਉੱਥੋਂ:uthon -
कहां से|ਕਿੱਥੋਂ:kithon -
इधर से|ਇੱਧਰੋਂ:idhron -
उधर से|ਉੱਧਰੋਂ:udhron -
पीछे से|ਪਿੱਛੋਂ:pichhon -
ऊपर से|ਉੱਤੋਂ:utton -
घर से|ਘਰੋਂ:gharon -
गोली से|ਗੋਲੀ:goli ਨਾਲ:naal
यहां पर|ਇੱਥੇ:ithe -
वहां पर|ਉੱਥੇ:uthe -
कहां पर|ਕਿੱਥੇ:kithe -
यहां पे|ਇੱਥੇ:ithe -
वहां पे|ਉੱਥੇ:uthe -
वही पे|ਉੱਥੇ:uthe -
यही पे|ਇੱਥੇ:ithe -
मेरे को|ਮੈਨੂੰ:mainu -
तेरे को|ਤੈਨੂੰ:tainu -
एक और|ਇੱਕ:ik ਹੋਰ:hor
कुछ और|ਕੁਝ:kujh ਹੋਰ:hor
और भी|ਹੋਰ:hor ਵੀ:vi
और कितना|ਹੋਰ:hor ਕਿੰਨਾ:kinna
और चाहिए|ਹੋਰ:hor ਚਾਹੀਦਾ:chahida
बहुत अच्छा|ਬਹੁਤ:bahut ਵਧੀਆ:vadhiya
कितना अच्छा|ਕਿੰਨਾ:kinna ਵਧੀਆ:vadhiya
धूम तड़ाऊ|ਧੂਮ:dhoom ਧੜੱਕਾ:dhadakka
थैंक यू|ਥੈਂਕ:thank ਯੂ:you
सो मच|ਸੋ:so ਮੱਚ:much
की नहीं|ਕਿ:ki ਨਹੀਂ:nahi
क्या बात है|ਕੀ:ki ਗੱਲ:gall ਹੈ:hai
"""
# verbs: the Hindi stem, the Punjabi one, in English letters
_VERBS = """
कर ਕਰ kar|मार ਮਾਰ maar|मर ਮਰ mar|बोल ਬੋਲ bol|चल ਚੱਲ chall|खोल ਖੋਲ੍ਹ khol|पकड़ ਫੜ fad|छोड़ ਛੱਡ chhadd|तोड़ ਤੋੜ tod|फेंक ਸੁੱਟ sutt|फेक ਸੁੱਟ sutt|भाग ਭੱਜ bhajj|रख ਰੱਖ rakh|निकल ਨਿਕਲ nikal|निकाल ਕੱਢ kaddh
रुक ਰੁਕ ruk|सुन ਸੁਣ sun|समझ ਸਮਝ samajh|डर ਡਰ darr|छुप ਲੁਕ luk|छिप ਲੁਕ luk|बच ਬਚ bach|मिल ਮਿਲ mil|लग ਲੱਗ lagg|काट ਕੱਟ katt|ढूंढ ਲੱਭ labb|पूछ ਪੁੱਛ puchh|सोच ਸੋਚ soch|बैठ ਬੈਠ baith|उठ ਉੱਠ uth|गिर ਡਿੱਗ digg|लिख ਲਿਖ likh|पढ़ ਪੜ੍ਹ parh
सक ਸਕ sak|चाह ਚਾਹ chah|मान ਮੰਨ mann|जान ਜਾਣ jaan|पहुंच ਪਹੁੰਚ pahunch|खेल ਖੇਡ khed|जीत ਜਿੱਤ jitt|हार ਹਾਰ haar|हंस ਹੱਸ hass|घूम ਘੁੰਮ ghumm|बन ਬਣ ban|टूट ਟੁੱਟ tutt|फस ਫਸ phas|फंस ਫਸ phas|मांग ਮੰਗ mang|भेज ਭੇਜ bhej|चाट ਚੱਟ chatt|छीन ਖੋਹ khoh
खींच ਖਿੱਚ khich|जोड़ ਜੋੜ jod|हट ਹਟ hatt|हिल ਹਿੱਲ hill|उड़ ਉੱਡ udd|भूल ਭੁੱਲ bhull|देख ਦੇਖ dekh|दिख ਦਿਸ diss|खुल ਖੁੱਲ੍ਹ khull|बज ਵੱਜ vajj|नाच ਨੱਚ nach|दौड़ ਦੌੜ daud|घुस ਵੜ vad|कूद ਛਾਲ_ਮਾਰ chhaal_maar|जल ਸੜ sad|दबा ਦਬਾ daba|बुला ਬੁਲਾ bula|बचा ਬਚਾ bacha|बना ਬਣਾ bana
मना ਮਨਾ mana|दिखा ਦਿਖਾ dikha|लगा ਲਗਾ laga|हटा ਹਟਾ hata|भगा ਭਜਾ bhaja|चला ਚਲਾ chala|छुपा ਲੁਕਾ luka|सुना ਸੁਣਾ suna|फसा ਫਸਾ phasa|डरा ਡਰਾ dara|उड़ा ਉਡਾ uda|मिला ਮਿਲਾ mila|घुमा ਘੁਮਾ ghuma|गिरा ਸੁੱਟ sutt|बता ਦੱਸ dass|उठा ਚੁੱਕ chukk|डाल ਪਾ pa|खिला ਖਵਾ khava|निकलवा ਕਢਵਾ kadhva|छुड़वा ਛੁਡਵਾ chhudva
खा ਖਾ* kha|पी ਪੀ* pee|रो ਰੋ* ro|जी ਜੀ* jee|आ ਆ aa|जा ਜਾ* jaa|सो ਸੌਂ saun|बैठा ਬਿਠਾ bitha|सता ਸਤਾ sata|मरवा ਮਰਵਾ marva|करवा ਕਰਵਾ karva|बढ़ ਵੱਧ vadh|चढ़ ਚੜ੍ਹ charh|उतर ਉੱਤਰ uttar|लड़ ਲੜ lad|पिघल ਪਿਘਲ pighal|मांज ਮਾਂਜ maanj|ला ਲਿਆ leya
"""
# Hindi endings: after a consonant, and after a vowel
_END_C = {"": "", "ता": "ta", "ते": "te", "ती": "ti", "ना": "na", "ने": "ne", "नी": "ni", "ो": "o", "ूं": "un", "ू": "un", "ूंगा": "unga", "ूंगी": "ungi",
          "े": "e", "ें": "en", "ेगा": "ega", "ेगी": "egi", "ेंगे": "enge", "ेंगी": "enge", "ोगे": "oge", "ोगी": "ogi", "ा": "pa", "ी": "pi", "ीं": "pin",
          "के": "kar", "कर": "kar", "िए": "o", "िएगा": "o", "ेो": "o"}
_END_V = {"": "", "ता": "ta", "ते": "te", "ती": "ti", "ना": "na", "ने": "ne", "नी": "ni", "ओ": "o", "व": "o", "ऊं": "un", "ऊ": "un", "ऊंगा": "unga",
          "ऊंगी": "ungi", "ए": "e", "एं": "en", "एगा": "ega", "एगी": "egi", "एंगे": "enge", "एंगी": "enge", "ओगे": "oge", "ओगी": "ogi", "या": "pa",
          "ई": "pi", "के": "kar", "कर": "kar", "इए": "o"}
# Punjabi endings: after a consonant, after a vowel, and after the vowel of the few short verbs (ਖਾ, ਪੀ)
_PA_C = {"": ("", ""), "ta": ("ਦਾ", "da"), "te": ("ਦੇ", "de"), "ti": ("ਦੀ", "di"), "o": ("ੋ", "o"), "un": ("ਾਂ", "aan"), "unga": ("ਾਂਗਾ", "anga"), "ungi": ("ਾਂਗੀ", "angi"),
         "e": ("ੇ", "e"), "en": ("ੀਏ", "iye"), "ega": ("ੇਗਾ", "ega"), "egi": ("ੇਗੀ", "egi"), "we": ("ਾਂਗੇ", "ange"), "oge": ("ੋਗੇ", "oge"), "ogi": ("ੋਗੀ", "ogi"),
         "pa": ("ਿਆ", "eya"), "pi": ("ੀ", "i"), "pin": ("ੀਆਂ", "iyan"), "kar": (" ਕੇ", " ke")}
_PA_V = {"": ("", ""), "ta": ("ਉਂਦਾ", "unda"), "te": ("ਉਂਦੇ", "unde"), "ti": ("ਉਂਦੀ", "undi"), "na": ("ਉਣਾ", "una"), "ne": ("ਉਣ", "un"), "ni": ("ਉਣੀ", "uni"),
         "o": ("ਓ", "o"), "un": ("ਵਾਂ", "van"), "unga": ("ਵਾਂਗਾ", "vanga"), "ungi": ("ਵਾਂਗੀ", "vangi"), "e": ("ਏ", "ye"), "en": ("ਈਏ", "iye"), "ega": ("ਵੇਗਾ", "vega"),
         "egi": ("ਵੇਗੀ", "vegi"), "we": ("ਵਾਂਗੇ", "vange"), "they": ("ਉਣਗੇ", "unge"), "oge": ("ਓਗੇ", "oge"), "ogi": ("ਓਗੀ", "ogi"), "pa": ("ਇਆ", "ya"), "pi": ("ਈ", "yi"),
         "pin": ("ਈਆਂ", "iyan"), "kar": (" ਕੇ", " ke")}
_PA_K = {**_PA_V, "ta": ("ਂਦਾ", "nda"), "te": ("ਂਦੇ", "nde"), "ti": ("ਂਦੀ", "ndi"), "na": ("ਣਾ", "na"), "ne": ("ਣ", "n"), "ni": ("ਣੀ", "ni"), "they": ("ਣਗੇ", "nge")}

_NUKTA = "़"
_JOINS = str.maketrans("", "", "\u200c\u200d")
_EDGE = re.compile(r"^([^\w\u0900-\u0963\u0966-\u097F]*)(.*?)([^\w\u0900-\u0963\u0966-\u097F]*)$", re.S)


def _whole(w: str) -> str:
    """Without the vowel signs the speech model puts where none can be (कोो, ओे, नहींा)."""
    w = re.sub("[ा-ौ]+(?=[ा-ौ])", "", re.sub("मेंैं?", "मैं", w))
    return re.sub("(?<=[अ-औं])[ा-ौ]", "", w)


def key(word: str) -> str:
    """A Hindi word as it is looked up: one way of writing its nasals, dots and glides."""
    w = unicodedata.normalize("NFD", word or "").translate(_JOINS).replace("ँ", "ं").replace("ः", "")
    w = re.sub("([जफखगक])" + _NUKTA, r"\1", _whole(w))
    w = re.sub("यी$", "ई", w)
    w = re.sub("ये(?=(ं|गा|गी|ंगे)?$)", "ए", w) if len(w) > 2 else w
    return w


def _read(text, sep="|"):
    for part in text.replace("\n", sep).split(sep):
        if part.strip():
            yield part.split()


_D = {key(p[0]): (p[1].replace("_", " "), p[2].replace("_", " ")) for p in _read(_LIST)}
_V = {key(p[0]): (p[1].replace("_", " ").rstrip("*"), p[2].replace("_", " "), p[1].endswith("*")) for p in _read(_VERBS)}
_T = {}
for _line in _TOGETHER.strip().splitlines():
    _hi, _to = _line.split("|")
    _T[tuple(key(x) for x in _hi.split())] = [("", "") if x == "-" else tuple(x.split(":")) for x in _to.split()]
_LONG = max(len(k) for k in _T)
_LOAN = {}
for _en, _pa, _hi in roman._MIXED_IN:                    # English words, as the speech model writes them in Hindi letters
    for _w in _hi.split():
        _LOAN.setdefault(key(_w), ((_pa.split() or [""])[0], _en))
_MATRA = re.compile("[ा-ौॢॣऄ-औ]$")
# after a stem that is also a word of its own (बना: made / make), these say it is the stem
_HELPERS = {key(w) for w in "दे दो दिया दी दिए दूं दूंगा दूंगी देंगे देगा देगी देते देता देती देना देनी ले लो लिया ली लूं लेते लेता लेना लेंगे के कर रहा रहे रही सकता सकते सकती रखा रखो रखे डालो".split()}
_GIVE = {key(w) for w in "कर दे छोड़ मार बता बचा खोल रख डाल फेंक फेक दबा हटा भगा दिखा उठा जाने करने रहने बना लगा तोड़ मिला सुना चला गिरा निकाल काट जोड़ भेज फोड़ घुमा होने बुला मरने आने पकड़ने लिख बोल लगने".split()}
_WE, _YOU, _THEY = {"हम", "अपन"}, {"आप"}, {key(w) for w in "वो वह ये यह लोग सब सभी दोनों उन्होंने".split()}
_LETS = {key(w) for w in "चलते निकलते भागते करते देखते लेते बनाते मिलते".split()}         # चलते हैं, with nobody named: we do
_WHERE = {key(w) for w in "है हैं गया गई गए जा से पे हो था थी थे जाओ जाना".split()}


def _verb(k: str):
    """(its Punjabi stem, in English letters, one of the short verbs?, which ending) for a form of a verb in the list."""
    for n in range(len(k), 0, -1):
        stem = k[:n]
        if stem in _V:
            code = (_END_V if _MATRA.search(stem) else _END_C).get(k[n:])
            if code is not None:
                return (*_V[stem], code)
    return None


def _form(pa, ro, short, code, who):
    if code == "enge":
        code = {"you": "oge", "they": "they"}.get(who, "we")
    if re.search("[ਾੀੇੋੂੈੌਆਈਏਓਊਐਔ]$", pa) and not pa.endswith("ਲਿਆ"):
        end = (_PA_K if short else _PA_V)[code]
        return pa + end[0], ro + end[1]
    if pa.endswith("ਂ") or pa.endswith("ਲਿਆ"):                          # ਸੌਂ, ਲਿਆ
        end = _PA_V[code]
        return pa + end[0], ro + end[1]
    n = "ਨ" if re.search("(ਰ|ੜ|ੜ੍ਹ|ਣ|ਨ)$", pa) else "ਣ"                     # ਕਰਨਾ, ਦੇਖਣਾ
    more = {"na": (n + "ਾ", "na"), "ne": (n, "an"), "ni": (n + "ੀ", "ni"), "they": (n + "ਗੇ", "ange")}
    end = more.get(code) or _PA_C[code]
    if ro.endswith("ll") and code in ("o", "", "kar"):
        ro = ro[:-1]                                                    # chalo, chal ke
    return pa + end[0], ro + end[1]


_LETTER = {"ऋ": "ਰਿ", "ृ": "ਿਰ", "ष": "ਸ਼", "श": "ਸ਼", "ॉ": "ਾ", "ॅ": "ੈ", "ऑ": "ਆ", "ऍ": "ਐ", "ऎ": "ਏ", "ऒ": "ਓ", "ॆ": "ੇ", "ॊ": "ੋ", "ळ": "ਲ਼", "ऱ": "ਰ",
           "ऩ": "ਨ", "ः": "", "।": "।", "॥": "।", "ॐ": "ਓਮ", "ऽ": ""}
_ASPIRATED = {"ख": "क", "घ": "ग", "छ": "च", "झ": "ज", "ठ": "ट", "ढ": "ड", "थ": "त", "ध": "द", "फ": "प", "भ": "ब"}


def spell(word: str) -> str:
    """The same sounds in Punjabi letters, by Punjabi's spelling: doubled letters with an addak, tippi or bindi for the n."""
    w = _whole(unicodedata.normalize("NFD", word or "").translate(_JOINS))
    out, i = "", 0
    while i < len(w):
        ch, two = w[i], w[i + 1:i + 3]
        if ch in "डढ" and two[:1] == _NUKTA:
            out, i = out + ("ੜ" if ch == "ड" else "ੜ੍ਹ"), i + 2
            continue
        if "क" <= ch <= "ह" and len(two) == 2 and two[0] == "्" and (two[1] == ch or _ASPIRATED.get(two[1]) == ch):
            out, i = out + "ੱ", i + 2                                    # बच्चा: ਬੱਚਾ
            continue
        if ch == "्":
            nxt = two[:1]
            if nxt == "य":                                              # प्यार: ਪਿਆਰ
                a = two[1:2]
                out, i = (out + "ਿਆ", i + 3) if a == "ा" else (out + "ਯ", i + 2)
                continue
            out, i = out + ("੍" if nxt in ("ह", "र", "व") and nxt else ""), i + 1
            continue
        if ch in "ंँ":
            before = out[-1:]
            out, i = out + ("ੰ" if before and ("ਕ" <= before <= "ਹ" or before in "ਿੁੂਅਇਉ਼ੜ") else "ਂ"), i + 1
            continue
        if ch in _LETTER:
            out += _LETTER[ch]
        elif ch == _NUKTA:
            out += "਼" if out[-1:] in ("ਜ", "ਫ", "ਖ", "ਗ") else ""
        elif "\u0966" <= ch <= "\u096F":
            out += chr(ord(ch) - 0x0966 + 0x30)
        elif ch == "य" and two[:1] == "ा" and out[-1:] in ("ਾ", "ੋ", "ਿ", "ੀ", "ਆ"):
            out += "ਇਆ"
            i += 1
        elif "\u0900" <= ch <= "\u097F":
            c = chr(ord(ch) + 0x100)
            out += c if unicodedata.name(c, "").startswith("GURMUKHI") else ""
        else:
            out += ch
        i += 1
    return unicodedata.normalize("NFC", out)


def convert(words: list) -> list:
    """For each Hindi word: (in Punjabi, in English letters). ("", "") when it went into the word before. Words in other
    letters are left as they are."""
    parts = [_EDGE.match(str(w or "")).groups() for w in words]
    keys = [key(p[1]) for p in parts]
    ends = [bool(re.search(r"[.?!।]", p[2])) for p in parts]
    out, i = [], 0

    def who(at):
        they = ""
        for j in range(at - 1, max(-1, at - 8), -1):
            if ends[j]:
                break
            if keys[j] in _WE:                                           # हम दोनों, हम लोग
                return "we"
            if keys[j] in _YOU:
                return "you"
            they = "they" if keys[j] in _THEY else they
        return they

    def one(at):
        k, src = keys[at], parts[at][1]
        nxt = keys[at + 1] if at + 1 < len(keys) and not ends[at] else ""
        was = keys[at - 1] if at and not ends[at - 1] else ""
        verb = _verb(k)
        if not roman.DEVANAGARI.search(src):
            return src, src
        if len(k) == 1 and ("क" <= k <= "ह" and k != "न" or k in "अउ") or "ऺ" <= k[:1] <= "्":
            return "", ""                                               # a breath or half a sound the speech model wrote down
        if k in _LOAN:
            return _LOAN[k][0] or spell(src), _LOAN[k][1]
        if k == "हैं" or (k == "है" and (was[-1:] == "े" and (was[-2:] == "ते" or was == "रहे") or who(at) == "we" and nxt != "ना" and was[-2:] in ("ते", "ती", "ता"))):
            doer = who(at) or ("we" if was in _LETS or key("चलो") in keys[max(0, at - 5):at] else "")
            return {"we": ("ਹਾਂ", "haan"), "you": ("ਹੋ", "ho")}.get(doer, ("ਨੇ", "ne"))
        if k == "से":
            return "ਤੋਂ", "ton"
        if k == "पर":                                                    # on, or but
            return ("ਪਰ", "par") if not was or was in ("है", "था", "थी", "थे", "गया", "गई", "गए", "दो", "लो", "हैं", "भाई") else ("ਤੇ", "te")
        if k == "और" and nxt == key("चाहिए"):
            return "ਹੋਰ", "hor"
        if k == "दो":                                                    # give, or two
            return ("ਦਿਓ", "deo") if was in _GIVE or was == key("बंद") else ("ਦੋ", "do")
        if k == "देंगे":
            return {"you": ("ਦਿਓਗੇ", "deoge"), "they": ("ਦੇਣਗੇ", "denge")}.get(who(at), ("ਦੇਵਾਂਗੇ", "devange"))
        if k == "लेंगे":
            return {"you": ("ਲਓਗੇ", "laoge"), "they": ("ਲੈਣਗੇ", "lainge")}.get(who(at), ("ਲਵਾਂਗੇ", "lavange"))
        if k == "की" and (nxt in ("है", "थी", "हैं")) and was and was not in _D:
            return "ਕੀਤੀ", "keeti"
        if k in ("कर", "के") and was in _V and was not in ("जान", "डर") and (k == "के" or nxt not in _HELPERS):
            return "ਕੇ", "ke"                                            # मिल कर, भाग के
        if k == "कहा" and nxt in _WHERE and was not in ("ने", "मैंने", "उसने", "इसने", "हमने", "तुमने"):
            return "ਕਿੱਥੇ", "kithe"                                       # (the n of कहां is often not heard)
        if k in _V and k[-1:] == "ा" and k not in ("जा", "आ", "खा") and k[:-1] in _V and nxt not in _HELPERS:
            pa, ro, short = _V[k[:-1]]                                   # मिला, बना, लगा: done, not the stem
            return ("ਚਲਾ", "chala") if k == "चला" else _form(pa, ro, short, "pa", "")
        if k in ("चलो", "चले", "चली"):
            return {"चलो": ("ਚਲੋ", "chalo"), "चले": ("ਚਲੇ", "chale"), "चली": ("ਚਲੀ", "chali")}[k]
        if k in _D:
            return _D[k]
        if verb:
            return _form(*verb, who(at))
        said = spell(src)
        return said, roman.to_roman(src)                                 # its sound (names, English words, misheard ones)

    while i < len(words):
        for n in range(min(_LONG, len(words) - i), 1, -1):
            if tuple(keys[i:i + n]) in _T and not any(ends[i:i + n - 1]):
                got = _T[tuple(keys[i:i + n])]
                break
        else:
            n, got = 1, [one(i)]
        for j in range(n):
            a, _w, b = parts[i + j]
            pa, ro = got[j]
            b2 = b.replace("।", ".")
            if pa or (a + b).strip():
                out.append((a + pa + b, a + ro + b2) if pa else ("", ""))
                if not pa and b.strip():                                 # its full stop goes to the word before
                    p, r = out[-2] if len(out) > 1 else ("", "")
                    if p:
                        out[-2] = (p + b, r + b2)
            else:
                out.append(("", ""))
        i += n
    return out


def is_hindi(texts) -> bool:
    """Is most of this written in Hindi letters?"""
    letters = "".join(texts)
    hindi = len(roman.DEVANAGARI.findall(letters))
    return hindi > 0 and hindi > 0.5 * sum(c.isalpha() or bool(roman.DEVANAGARI.match(c)) for c in letters)


def text(hindi: str, in_roman=False) -> str:
    """A line of Hindi in Punjabi: in its own letters, or in English ones."""
    return " ".join(p[1 if in_roman else 0] for p in convert((hindi or "").split()) if p[0])


def captions(words: list, in_roman=False) -> list:
    """Caption words ({'w', 's', 'e'}) heard in Hindi, in Punjabi, each on its own moment."""
    out = []
    for w, (pa, ro) in zip(words, convert([w.get("w", "") for w in words])):
        said = (ro if in_roman else pa).split()
        if not said:
            if out:
                out[-1] = dict(out[-1], e=w["e"])
            continue
        step = (w["e"] - w["s"]) / len(said)
        out += [dict(w, w=x, s=round(w["s"] + step * i, 3), e=round(w["s"] + step * (i + 1), 3)) for i, x in enumerate(said)]
    return out
