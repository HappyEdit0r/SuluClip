# What's new in SuluClip

## Web version

- SuluClip in the browser: choose a video, get captioned vertical clips, with nothing to install. The video stays on the device. It lives in `site/` and is published with Vercel.
- Captions without a key: the speech is written down on the visitor's own device (a download of about 80 MB, the first time only). Good in English; Hindi, Urdu and Punjabi come out much better with Gemini.
- Fixed: writing captions could wait for ever. Every request to Gemini now has a time limit, other models are tried when one is busy or used up, and when nothing helps the page says why and what to do.

## Next version

- SULUBOT: a chatbot for YouTube Live, inside SuluClip. It writes in your chat with a YouTube channel of its own, joins every livestream by itself, and works like Nightbot: default commands, your own commands (also from chat, with !addcom), timers, spam protection, regulars, giveaways, points, song requests, alerts and OBS overlays.
- SULUBOT has a face and a new look: a 3D robot that is awake in your chat and asleep while it waits, a guided setup that shows one step at a time, and a clear answer when the wrong channel was picked on Google's page. Without a second channel it can write as your own.
- SULUBOT is for YouTube only. The Discord and Twitch parts of its first version are gone. What was saved for them stays until you delete it in Bot Settings. SuluClip itself still clips Twitch and Kick streams as before.
- SULUBOT looks like the rest of SuluClip: the same orange, dark brown and white, the same buttons, fields and menus, on every page. It uses SuluClip's own color variables, so the two can't drift apart. The robot's red is orange now.
- Who can make clips from chat: only you and the people you invite, on the AutoClip page or with !invite @name. Moderators need an invite too. Everyone can still chat. You can go back to a whole group, such as all moderators.
- Auto best clips: one switch on SULUBOT's AutoClip page. SULUBOT tells SuluClip the moment you are live, the recording starts by itself, the AI cuts the best moments, and the three best are marked. The page says what is in the way when something is. A recording you stop by hand stays stopped.
- Auto clean: full videos deleted after 15 hours and clips after 24 hours, for good, once you switch it on. What you have at that moment gets its full time first. Each clip shows how long it has left, and Keep makes it stay. Clips waiting to be posted, or shared with a link, stay too. Every account has its own.
- Fixed: recording a YouTube stream now tries every way SuluClip has of reaching YouTube, as downloads already did, instead of only the first.
- Clips from chat: a moderator types !clip30 and SuluClip cuts it from the recording. Nothing is shared until you approve it, and a shared link can be taken back.
- SuluAI answers !ai in chat and translates with !translate, in Punjabi, Hindi, Urdu or English, with a daily limit of its own.
- SuluBot is off until you set it up. Without it, SuluClip works exactly as before.

## 1.3.95

- SULU AI Engine: SuluClip's own AI, on your own computer. No key, no account, no cost and no limits, and what is said in your videos isn't sent to any AI service. Set it up on the AI page with one press (about 2.7 GB, once). After that it works without the internet.
- Local only is on from the start: no outside AI service is used, also when a key was saved. The key and settings are kept, and come back when you switch Local only off.
- Three modes: Fast, Balanced and Quality. Each uses the chip that is quicker on your computer, and a lighter one takes over when memory is short. The AI page shows what is measured: speed, processor, memory, graphics card and storage.
- Pause a video and go on later, try a failed one again, and one video at a time while the AI runs on this computer.
- Captions as SRT and VTT files, silences cut out with one press, and clips in square and wide, at 720p, 1080p and, from a sharp enough video, 4K.
- Names and gaming words: write yours down once in Settings, Speech models, and captions spell them right. Common English and gaming words in Punjabi and Hindi talk are spelled right by themselves.
- An NVIDIA graphics card writes the video files, when there is one.
- Private access: use SuluClip from your phone and let one more person sign in, through Tailscale, never over the open internet.
- Start with Windows, and SuluClip comes back by itself after a crash.
- Streams made for phones, with a small camera above the game: the camera is now shown much bigger, the game fills the rest, and neither is stretched. The heading and the captions no longer cover the streamer's face.
- Punjabi captions for Hindi talk, in English letters or in Punjabi ones, made on your own computer in no time, with each word on its own moment.
- Hindi and Punjabi are told apart much better on Auto. Hindi streams were sometimes written down by the Punjabi model, and nearly every word came out wrong.
- Cleaner caption words: half sounds are left out, broken letters are mended, Granny is spelled right however she is heard, and over 150 more English and gaming words are spelled the English way.
- Clips: what is loud and lively decides between moments with the same score, and a clip ends before the hellos to the chat.
- The empty black strip under the game, in some streams made for phones, is cut off.
- Fixed: numbers such as "10:" in front of the words in captions.
- Setup-SuluAI.bat, Start-SuluAI.bat, Stop-SuluAI.bat and Repair-SuluAI.bat in SuluClip's folder.

## 1.3.1

- Fixed: installing a new version while SuluClip was still running left the old one going in the background, so nothing seemed to change. Opening SuluClip now closes the old one and starts the new one. If it is recording or making clips, it says so and waits.
- Fixed: the "Refresh now" message that kept coming back after such an install.

## 1.3.0

- Live updates: new versions install by themselves while nothing is recording or being made and nobody is using SuluClip. On by default when SuluClip was installed with the setup file.
- Updates has its own button in the menu on the left, showing On, Off or New version, and one under More. The switch is at the top of the page, with Check now next to it.
- Updates are found even though the GitHub repository is private: SuluClip gets them from its own update page.
- A copy from the ZIP says it can't update itself, and gives you the setup file that can.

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
