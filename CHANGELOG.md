# What's new in SuluClip

## Web version

- SuluClip in the browser: choose a video, get captioned vertical clips, with nothing to install. The video stays on the device. It lives in `site/` and is published with Vercel.
- Captions without a key: the speech is written down on the visitor's own device (a download of about 80 MB, the first time only). Good in English; Hindi, Urdu and Punjabi come out much better with Gemini.
- Fixed: writing captions could wait for ever. Every request to Gemini now has a time limit, other models are tried when one is busy or used up, and when nothing helps the page says why and what to do.

## 1.2.0

- SuluClip understands Punjabi, Hindi and Urdu. A speech model for each writes down what is said on your own computer, so the best moments are found from the real words instead of from English guesses.
- Spoken language on Auto: SuluClip finds out which language a video is in and gets that model by itself (Punjabi, Hindi or Urdu about 188 MB, once). It no longer has to be picked.
- Punjabi, Hindi and Urdu captions are shown right when each word is said. Before, Gemini's times were used, which can be seconds off.
- Punjabi videos that YouTube takes for Hindi are written down again in Punjabi.
- "Only the best ones" means it: with How many clips and Lowest score on Auto, weak moments are left out instead of filling up the list. If nothing in a video is good, you still get its three best.
- Without an AI key that can listen, Punjabi captions come out in everyday Roman spelling, or in Gurmukhi when you pick it.
- Streamers are on Auto too. For live recordings of a streamer who doesn't speak English, pick the language on their Setup page.

## 1.1.0

- Punjabi captions, in Gurmukhi (ਪੰਜਾਬੀ) or in Roman letters. Pick them as the caption language for a video or a streamer.
- Punjabi speech keeps its own words in the captions instead of being turned into English (when your AI is Gemini, which can listen to the clip).
- Update now: a SuluClip installed with the setup file finds new versions by itself and installs them in one click. If a new version can't start, the one you had comes back.
- A shorter front page on GitHub, with pictures, and a full guide in docs/GUIDE.md.

## 1.0.0

- The first SuluClip: its own name, logo and icon, a one-file Windows setup, and its own port, so it can run beside PeakCut.
- Setup picks a Python version that all of SuluClip's parts can be installed on.
- Based on PeakCut (MIT licence).
