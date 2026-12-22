# SuluClip

Turn long videos and live streams into captioned vertical clips, ready to post. Free and open source: it runs on your
own computer, with your own AI key.

Paste a YouTube, Twitch or Kick link (or upload a file) and SuluClip finds the moments worth clipping, cuts them to
9:16, adds word-by-word captions and a hook, and can post them to your connected accounts. It can also record a
live stream and clip the highlights while the stream is still running.

**[Download SuluClip for Windows](https://github.com/kanwarjotsahota01-a11y/SuluClip/releases/latest)**: get `SuluClip-Setup.exe` and run it.

SuluClip is based on [PeakCut](https://github.com/haziqahmedqasmi/peakcut), an MIT-licensed open-source project. It is
a separate project: it is not run or endorsed by PeakCut.

## What it does

- **Clips from any video.** Transcribes the audio, asks an AI which moments would hold a stranger's attention, and
  renders each one with captions in one of 23 ready-made styles, or a style of your own. Let it decide how many clips,
  how long and how good, or set that yourself, and tell the AI in your own words what to look for.
- **Layouts for every video.** Fill the screen, split two people, game with the facecam on top, or follow the speaker.
- **Fix it by hand.** Mark a part of the video to clip it yourself, re-trim a clip in seconds, or open it in the Studio
  for cuts, text and music.
- **Live clipping.** Records a stream into a rolling buffer and clips as it happens, using loudness, chat activity
  and the transcript. Clip any part from the live timeline, or pause the AI while the stream keeps recording.
- **Several languages.** Hears English, Arabic and Russian. Captions can be translated into other languages, with fonts
  for Urdu, Hindi, Cyrillic and Vietnamese.
- **Workspaces per creator.** Channels, clip settings, posting rules and an activity log for each creator you clip.
- **Posting.** Paste one [Zernio][zernio] key to post to YouTube, Instagram, TikTok, X, LinkedIn and Threads, or use
  your own developer apps. Then queue or auto-post finished clips, with spacing and daily caps (see
  [Posting your clips](#posting-your-clips)).
- **No sign-in on your own computer.** It opens straight into the dashboard. On a shared server, switch accounts on
  (`SULUCLIP_ACCOUNTS=1`) for email or Google sign-in and an admin dashboard.
- **Your own AI.** Gemini, OpenAI, Grok, Groq, OpenRouter, Claude, a local model through Ollama, or anything that
  speaks the OpenAI chat format. A working AI key is needed: without one, no clips are made.

### Buffered quality review (optional)

Off by default. Turn it on for a streamer under their settings, **How the AI decides**. Instead of reacting to
jumps and phrases, SuluClip waits for a batch of 10 to 15 minutes, looks at frames and the transcript together, and
makes at most one clip, only when two checks approve it. Many batches give no clip. It uses your own score,
length and clips-per-hour settings. It needs an AI model that can look at pictures, and sends frames of the stream
to your AI service, which usually costs more per check than words alone. The AI sees still frames, not video, so it
can miss quick or quiet moments. A moment already clipped by hand is not clipped again.

## Quick start

### Windows

Run **SuluClip-Setup.exe**, or put this folder somewhere short such as `C:\suluclip` and double-click **SuluClip.bat**.
The first time, it asks before installing Python 3.12 and ffmpeg if they are missing, installs what SuluClip needs in
its own `.venv` folder, puts a SuluClip icon on your desktop and opens the dashboard. After that, use the icon.

### Mac or Linux

You need Python 3.11, 3.12 or 3.13 and `ffmpeg` (`brew install ffmpeg` or `sudo apt install ffmpeg`). In this folder:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m studio.launch
```

### First start

The speech model downloads by itself the first time (about 480 MB, once). SuluClip opens at http://127.0.0.1:8787 with
no sign-in. Open the **AI** page (the AI card at the bottom of the sidebar), choose your AI service, paste your key and
press **Save and test** (see [Choose your AI](#choose-your-ai)). No clips are made until this works.

Keep SuluClip in a short folder that stays put. On Windows a very long folder path stops the speech model from loading
(Windows can't open files whose full path is over 260 characters).

No computer to install it on? On GitHub, choose **Code → Codespaces → Create codespace**: it sets itself up and offers to
open SuluClip in your browser. Keep port 8787 **Private** there: SuluClip has no sign-in of its own unless you turn it on.

## Choose your AI

SuluClip needs a chat model that can return JSON. The easy way is in the dashboard: the **AI** page. Pick the
service, paste your key, press **Find models** to choose from the service's own list, then **Save and test**. The
key is kept in the data folder on your machine and is never shown again.

If you prefer a file (or run a server), the same three things can go in `.env`. What is saved in the dashboard wins:

```ini
SULUCLIP_AI_PROVIDER=gemini
SULUCLIP_AI_MODELS=gemini-3.5-flash-lite,gemini-3.1-flash-lite
SULUCLIP_AI_KEY=your-key-here
```

**Which Gemini model.** Older models may be refused for new keys: on the **AI** page, press **Find models** to see what
yours can use.

| `SULUCLIP_AI_PROVIDER` | Service | Where to get a key |
|---|---|---|
| `gemini` | Google Gemini | https://aistudio.google.com/apikey |
| `openai` | OpenAI | https://platform.openai.com/api-keys |
| `xai` | Grok (xAI) | https://console.x.ai |
| `groq` | Groq | https://console.groq.com/keys |
| `openrouter` | OpenRouter (many models, one key) | https://openrouter.ai/keys |
| `anthropic` | Claude | https://console.anthropic.com |
| `deepseek` | DeepSeek | https://platform.deepseek.com/api_keys |
| `mistral` | Mistral | https://console.mistral.ai/api-keys |
| `together`, `fireworks`, `cerebras`, `nvidia` | Hosted open models | each service's own site |
| `moonshot`, `qwen` | Kimi, Qwen | each service's own site |
| `lmstudio` | A model on your own machine, no key | https://lmstudio.ai |
| `ollama` | A model on your own machine, no key | https://ollama.com |
| `custom` | Any OpenAI-compatible address: also set `SULUCLIP_AI_BASE_URL` | |

- `SULUCLIP_AI_MODELS` is the model id exactly as the service names it. Model names change often, so check the
  service's current list. Several ids separated by commas are tried in order, which gives you a fallback.
- A fast, inexpensive model is the right choice. A one-hour video is read in about four requests.
- You pay the AI service directly for what you use. The **AI** page in the app shows how many requests and
  tokens each video took.
- Speech to text does not use the AI service. It runs on your own machine, so audio never leaves it.

### Videos in Arabic

SuluClip hears English by default. To clip videos in Arabic, add the Arabic speech model once in
**Settings → Speech models** (about 107 MB), or choose **Arabic** under Options when adding a video and SuluClip
offers to download it. Set a creator's language on their Setup page so their live recordings use it too.
It understands Modern Standard Arabic and everyday dialects, and the AI turns English words said in between
back into English. Captions on the clips are in English.

### Videos and streams in Russian

Choose **Russian** in the same places (Options, a creator's Setup, or **Settings → Speech models**). Russian is
heard with GigaAM v3 by Sber (about 170 MB), which also puts in punctuation and capital letters. Captions, headings,
titles and hashtags stay in Russian, in Cyrillic letters. A caption font without Cyrillic letters is swapped for the
closest one that has them (Montserrat, Oswald or Russo One), for Russian text only. On a live stream, saying
"клипни", "клипайте", "заклипайте" and the like works like "clip it". "Клип" on its own does not, since it can mean
a music video.

## Settings

Everything is set through environment variables, normally in a `.env` file next to this README.
[`.env.example`](.env.example) lists every setting with a short explanation. The ones that matter first:

| Setting | What it is for |
|---|---|
| `SULUCLIP_AI_PROVIDER`, `SULUCLIP_AI_MODELS`, `SULUCLIP_AI_KEY` | The AI that picks clips and writes titles (or set it in the dashboard) |
| `SULUCLIP_ACCOUNTS` | `1` makes everyone sign in. Use it on any server other people can reach |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional: Sign in with Google, and connecting YouTube |
| `SULUCLIP_SMTP_*`, `SULUCLIP_MAIL_FROM` | Optional: confirmation and password emails |
| `SULUCLIP_DATA` | Where videos, clips and the database are kept (default `./data`) |
| `ZERNIO_API_KEY` | Post through Zernio with one key (see [Posting your clips](#posting-your-clips)) |

`.env`, the `secrets/` folder and all user data are ignored by git. Keep keys there, never in the code.

## Posting your clips

SuluClip can post finished clips for you, by hand, on a schedule, or by itself as they are made. There are two ways to
set it up. Both stay available, and you can use them side by side.

### Recommended: Zernio, one key for six networks

[Zernio][zernio] posts to YouTube, Instagram, TikTok, X, LinkedIn and Threads through one API
key, so you don't have to register a developer app with each network.

1. [Get a free key from Zernio][zernio]: make an account (free for 2 social accounts, no card needed) and connect the social accounts you want to post to there.
2. On Zernio's **API keys** page, create a key and copy it. Zernio shows it only once.
3. In SuluClip, open **Settings → Connected apps**, paste it on the Zernio card and press **Connect**. SuluClip checks
   the key with Zernio and lists your Zernio accounts. Accounts you add or remove on Zernio later show up in SuluClip by themselves.

From then on, Zernio accounts can be picked like any other: when posting a clip, on the Schedule, and for a
streamer's or campaign's auto-post. SuluClip uploads the clip to Zernio, Zernio posts it, and the post shows as
Posted with its link once it is up (or Failed, with Zernio's reason). Views are not tracked for Zernio posts; see
them in Zernio.

Good to know:

- The key is checked when you save it, kept in your own data folder, and never shown again (only its last four
  characters). With sign-in switched on, each person pastes their own key and only sees their own accounts.
- On your own computer (sign-in off) you can put the key in `.env` instead: `ZERNIO_API_KEY=...` (or
  `ZERNIO_API_KEY_FILE` pointing to a file with it). On a shared site the `.env` key is ignored, so nobody can post
  to your accounts.
- Zernio is a separate service with its own pricing, which can change; see [Zernio][zernio]. Posts to X go
  through X's paid API, so Zernio passes X's per-post charge on. SuluClip itself stays free, and Zernio is never
  required.
- `SULUCLIP_ZERNIO=0` hides the Zernio option. `ZERNIO_LINK` sets where the Zernio links in the app go.
- AI agents: [skills/zernio-posting/SKILL.md](skills/zernio-posting/SKILL.md) tells an agent how to post SuluClip
  clips through Zernio.

### Alternative: your own developer apps

If you would rather not use a service in between, register your own app with each network once, and people connect
their accounts with one click. In **Settings → Connected apps**, under **Or use your own apps**, press **Set up** on
each and follow the steps shown, or put the keys in `.env` (see [`.env.example`](.env.example) and
[DEPLOY.md](DEPLOY.md#connecting-youtube-instagram-and-tiktok)):

| Network | Where to make the app | Keys in `.env` |
|---|---|---|
| YouTube | Google Cloud console | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Instagram | Meta for Developers | `SULUCLIP_IG_APP_ID`, `SULUCLIP_IG_APP_SECRET` |
| TikTok | TikTok for Developers | `SULUCLIP_TIKTOK_CLIENT_KEY`, `SULUCLIP_TIKTOK_CLIENT_SECRET` |
| X | X Developer Console (posting needs a paid X developer plan) | `SULUCLIP_X_CLIENT_ID`, `SULUCLIP_X_CLIENT_SECRET` |
| LinkedIn | LinkedIn Developers | `SULUCLIP_LINKEDIN_CLIENT_ID`, `SULUCLIP_LINKEDIN_CLIENT_SECRET` |
| Threads | Meta for Developers, Threads use case | `SULUCLIP_THREADS_APP_ID`, `SULUCLIP_THREADS_APP_SECRET` |

Until each network reviews your app, uploads may stay private and only test accounts can connect. Instagram and
Threads fetch each clip from your server, so they need SuluClip on a public https address. LinkedIn sign-ins last
60 days; SuluClip shows the date, then you press Connect again.

## Gaming streams: the facecam

For a streamer with a webcam on screen, choose the **Gameplay + facecam** layout in your style (**Styles**). The game then
fills the whole vertical clip and the streamer's webcam is cut out of the stream and placed over it, so viewers see
the play and the reaction at once.

SuluClip finds the webcam by itself, wherever the streamer put it: any corner, halfway down either side, along the top
or bottom, with a margin round it, or a phone held upright. When no webcam is found, the game simply fills the screen.

By default the webcam sits flush against the left edge, 500 px down the 1080x1920 clip (a little above the middle),
380 px wide. That spot is clear of the like, comment and share buttons down the right side of Shorts, Reels and
TikTok, of the account name and description along the bottom and the search icon at the top right, of the heading
and the captions, and of the game's main character, who is usually in the middle. A narrow webcam (a phone held
upright) is kept to at most 300 px tall and gets narrower instead, still against the left edge. To put it somewhere
else, set `SULUCLIP_CAM_X` and `SULUCLIP_CAM_Y` in `.env` (its top-left corner, in pixels of the clip); if it then sits
where the heading is, the heading moves below it.

## Admins

This only matters with accounts switched on (`SULUCLIP_ACCOUNTS=1`); without them you are the owner and can do
everything. An account is an admin only when the database says so. No email address is special in the code and no web request
can change a role. Do it on the machine that runs SuluClip:

```bash
python -m studio.admin grant you@example.com
```

`revoke` and `list` work the same way. The admin dashboard is at `/admin` and answers "not found" to everyone else.

## How it is built

| Part | What it is |
|---|---|
| `studio/` | The server: FastAPI, the clip pipeline, live recording, accounts |
| `studio/ai.py` | The only file that talks to an AI service. Add a provider here |
| `web/` | The pages: landing, sign-in, the app, the admin dashboard (plain HTML, CSS and JavaScript, no build step) |
| `tests/` | Tests that run against a throwaway copy of the app |
| `deploy/`, `Dockerfile`, `docker-compose.yml` | One-server deployment with PostgreSQL and automatic HTTPS |

Video work is done with `ffmpeg` and `yt-dlp`. Speech is transcribed with `sherpa-onnx` and NVIDIA's Parakeet
model (English) and FastConformer Arabic model, both released by NVIDIA under the Creative Commons Attribution 4.0
licence (CC-BY-4.0), and Sber's GigaAM v3 (Russian, MIT licence) as exported by the sherpa-onnx project. The Arabic
model was converted for sherpa-onnx with `tools/export_arabic_model.py`. Montserrat, Oswald and Russo One are under
the SIL Open Font License (`studio/fonts/OFL-*.txt`).
Data is kept per user: accounts in the database (SQLite on your own computer, PostgreSQL on a server), videos and
clips in each user's own folder. [AGENTS.md](AGENTS.md) is a short map of the code for contributors and AI coding
assistants.

## Where your videos and clips are kept

Everything SuluClip keeps is in one folder: videos, clips, recordings, creators, settings and the speech model. By
default it is the `data` folder inside SuluClip. **Settings, Storage** shows the folder and how much room its drive
has, opens it in one click, and lets you move it to another drive: choose the new folder, and SuluClip moves
everything there the next time it starts. If the drive is nearly full, SuluClip says so and stops taking new videos
until there is room. (`SULUCLIP_DATA` in `.env` still works and takes priority.)

## Updating

Updates are off until you choose where they come from. Put SuluClip in a GitHub repository of your own, install it with
`git clone`, and set this in `.env`:

```ini
SULUCLIP_UPDATE_REPO=your-name/suluclip
```

SuluClip then checks that repository once a minute and shows a notice in the dashboard when it has a newer version.
**Settings, Updates** can install it for you. Your `.env`, keys and clips are not touched, and changes you made to the
files are saved first in `data/my-changes`. If you installed with SuluClip-Setup.exe, run a newer setup file instead:
it keeps your videos, clips and settings.

Don't point this at the PeakCut repository: its versions would replace SuluClip's name, logo and changes.

## Making a new version

1. Change the code and push it to `main`.
2. On GitHub, open **Actions → Release → Run workflow** and type the next version number, such as `1.0.1`.
3. GitHub builds `SuluClip-Setup.exe`, installs and starts it on a Windows machine, and publishes it on the
   **Releases** page only if that works.

**Actions → Tests** runs the full test suite; it also runs by itself on pull requests.

## Deploy

[DEPLOY.md](DEPLOY.md) walks through a single server with Docker: the app, PostgreSQL, and Caddy for HTTPS.

```bash
docker compose up -d --build
```

## How it behaves under load

- The page asks the server one small question every few seconds. When nothing has changed, the answer comes
  straight from memory.
- Each person's videos wait in their own line and the lines take turns, so one person cannot hold everyone up.
- The server measures its own processor, memory and disk every second. Extra videos and recordings start only
  while there is room, wait briefly when it is nearly full, and continue the moment it frees up.
- There are no limits on upload size, video length, recordings, creators or storage unless you set them in
  `.env`. Five videos can be sent at once. Request sizes are always capped, so junk can't fill the memory.

## Tests

```bash
python tests/run.py
```

This starts a copy of the app on a spare port with an empty temporary data folder, runs the permission, abuse and
queue tests against it, then removes it. It needs no keys and never touches real data.

## Security

- With sign-in off, SuluClip listens on this computer only (`127.0.0.1`), refuses changes sent by other websites,
  and only answers to its own address. Do not expose it to the internet that way: turn accounts on.
- Passwords are stored only as salted scrypt hashes. Sessions are random tokens stored hashed; cookies are HTTP-only.
- Every route works out who is asking from the session, never from the request, so users only reach their own data.
- Only known video sites are fetched, and text from videos is treated as data when it is shown to the AI.
- Found a problem? Please report it privately through the repository's security advisories instead of opening a
  public issue.

## Using it responsibly

Clip videos you made, or have permission to use. You are responsible for the rights to what you download, clip and
post, and for following the terms of the sites you fetch from and post to.

## Licence

[MIT](LICENSE). Caption fonts in `studio/fonts/` are under the SIL Open Font License, except Luckiest Guy (Apache
2.0); the licence texts are in the same folder.

The PeakCut name and logo belong to the PeakCut project and are not used here.

[zernio]: https://zernio.com
