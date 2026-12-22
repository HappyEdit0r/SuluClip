# SuluClip guide

Everything in detail. New here? Start with the [front page](../README.md).

- [Choose your AI](#choose-your-ai)
- [Settings](#settings)
- [Posting your clips](#posting-your-clips)
- [Gaming streams: the facecam](#gaming-streams-the-facecam)
- [Buffered quality review (optional)](#buffered-quality-review-optional)
- [Where your videos and clips are kept](#where-your-videos-and-clips-are-kept)
- [Updating](#updating)
- [Admins](#admins)
- [Making a new version](#making-a-new-version)
- [Deploy](#deploy)
- [How it is built](#how-it-is-built)
- [How it behaves under load](#how-it-behaves-under-load)
- [Tests](#tests)
- [Security](#security)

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

### Captions in Punjabi, Hindi, Urdu and more

Pick a **caption language** when you add a video, or on a streamer's Setup page. Besides English you can choose Punjabi
(in Gurmukhi, ਪੰਜਾਬੀ, or in Roman letters), Hindi, Urdu, Hinglish, Spanish, Portuguese, French, German, Italian, Indonesian,
Turkish, Russian and Vietnamese. The AI translates by meaning, line by line, and the heading follows.

### Which language SuluClip hears

What SuluClip can *hear* is a separate thing. Its speech models run on your own computer, one per language: English, Punjabi,
Hindi, Urdu, Arabic and Russian. **Spoken language** is on **Auto**: SuluClip listens to a few stretches of the video, finds out
which language it is, and gets that language's model the first time it's needed (about 188 MB for Punjabi, Hindi or Urdu, plus
110 MB once for the language finder). The language it found is shown on the video's card. Pick the language yourself when it got
it wrong, for example in a video that mixes two.

- Hindi and Urdu sound the same when spoken, so Auto says Hindi for both. Pick **Urdu** if you want captions in Urdu script.
- Punjabi, Hindi and Urdu speech is written in Roman letters unless you pick the script. With **Gemini** as your AI, Gemini also
  listens to each clip and writes the words; SuluClip's own model puts each one on the moment it is said.
- Live recordings can't wait to find out: on Auto they are heard in the language of the streamer's last video, or English. For
  a streamer who speaks another language, pick it on their Setup page.

### Videos in Arabic

Auto finds Arabic too. You can also add the Arabic speech model yourself in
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

Everything is set through environment variables, normally in a `.env` file in the SuluClip folder.
[`.env.example`](../.env.example) lists every setting with a short explanation. The ones that matter first:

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
- AI agents: [skills/zernio-posting/SKILL.md](../skills/zernio-posting/SKILL.md) tells an agent how to post SuluClip
  clips through Zernio.

### Alternative: your own developer apps

If you would rather not use a service in between, register your own app with each network once, and people connect
their accounts with one click. In **Settings → Connected apps**, under **Or use your own apps**, press **Set up** on
each and follow the steps shown, or put the keys in `.env` (see [`.env.example`](../.env.example) and
[DEPLOY.md](../DEPLOY.md#connecting-youtube-instagram-and-tiktok)):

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

## Buffered quality review (optional)

Off by default. Turn it on for a streamer under their settings, **How the AI decides**. Instead of reacting to
jumps and phrases, SuluClip waits for a batch of 10 to 15 minutes, looks at frames and the transcript together, and
makes at most one clip, only when two checks approve it. Many batches give no clip. It uses your own score,
length and clips-per-hour settings. It needs an AI model that can look at pictures, and sends frames of the stream
to your AI service, which usually costs more per check than words alone. The AI sees still frames, not video, so it
can miss quick or quiet moments. A moment already clipped by hand is not clipped again.

## Where your videos and clips are kept

Everything SuluClip keeps is in one folder: videos, clips, recordings, creators, settings and the speech model. By
default it is the `data` folder inside SuluClip. **Settings, Storage** shows the folder and how much room its drive
has, opens it in one click, and lets you move it to another drive: choose the new folder, and SuluClip moves
everything there the next time it starts. If the drive is nearly full, SuluClip says so and stops taking new videos
until there is room. (`SULUCLIP_DATA` in `.env` still works and takes priority.)

## Updating

**Installed with SuluClip-Setup.exe:** **Live updates** are on. SuluClip looks for a new version every five minutes and
installs it by itself while nothing is recording or being made and nobody is using it. **Updates**, in the menu on the left,
has the switch, **Check now** and **Update now**. The new setup file is downloaded, checked against its fingerprint, installed,
and SuluClip starts again. If the new version can't start, the one you had comes back. Running a newer setup file yourself does
the same job.

**Installed with `git clone`:** the same page works (the switch starts off, and the repository has to be public), and SuluClip
looks once a minute. Changes you made to its files are
saved first in `data/my-changes`, then put back on top of the new version.

**With Docker:** `git pull && docker compose up -d --build`.

**From the ZIP:** that copy can't update itself. Its Updates page gives you the setup file; install it once.

Your `.env`, keys, videos and clips are never touched. New versions come from an update page on the SuluClip website, whose
address isn't linked anywhere, and from the repository's Releases page when it is public. Anyone who has that address, which
is in the program, can download the setup file. To get updates from a repository of your own, set `SULUCLIP_UPDATE_REPO=your-name/suluclip` in `.env`; `SULUCLIP_UPDATE_CHECK=0` turns the
check off. Don't point it at the PeakCut repository: its versions would replace SuluClip's name, logo and changes.

## Admins

This only matters with accounts switched on (`SULUCLIP_ACCOUNTS=1`); without them you are the owner and can do
everything. An account is an admin only when the database says so. No email address is special in the code and no web request
can change a role. Do it on the machine that runs SuluClip:

```bash
python -m studio.admin grant you@example.com
```

`revoke` and `list` work the same way. The admin dashboard is at `/admin` and answers "not found" to everyone else.

## Making a new version

1. Change the code, write what is new under a heading with the next number in [CHANGELOG.md](../CHANGELOG.md), and push to `main`.
2. On GitHub, open **Actions → Release → Run workflow** and type that number, such as `1.2.0`.
3. GitHub builds `SuluClip-Setup.exe`, installs, starts, updates and uninstalls it on a Windows
   machine, and publishes it on the **Releases** page only if all of that works. Then it puts it on the update page
   (`site/updates/`), and checks that an old copy updates itself from there.

**Actions → Tests** runs the full test suite; it also runs by itself on pull requests.

## The web version

`site/` is SuluClip as a web page. It works on a video file the visitor chooses, inside their own browser: the video is never
uploaded, and with their own Gemini key only its sound goes to Google. It has no links from YouTube, no live recording and no
posting: those need the Windows app or a server. Vercel publishes it from this repository with **Root Directory** set to `site`
and no build command; every push to `main` updates it.

Captions are written by Gemini when the visitor adds a key, or on their own device without one. The device way is good in English;
for Hindi, Urdu and Punjabi use Gemini.

## Deploy

[DEPLOY.md](../DEPLOY.md) walks through a single server with Docker: the app, PostgreSQL, and Caddy for HTTPS.

```bash
docker compose up -d --build
```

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
licence (CC-BY-4.0), Sber's GigaAM v3 (Russian, MIT licence) as exported by the sherpa-onnx project, and AI4Bharat's
IndicConformer (Punjabi, Hindi and Urdu, MIT licence). OpenAI's Whisper tiny (MIT licence) finds the language. The Arabic
model was converted for sherpa-onnx with `tools/export_arabic_model.py`. Montserrat, Oswald and Russo One are under
the SIL Open Font License (`studio/fonts/OFL-*.txt`).
Data is kept per user: accounts in the database (SQLite on your own computer, PostgreSQL on a server), videos and
clips in each user's own folder. [AGENTS.md](../AGENTS.md) is a short map of the code for contributors and AI coding
assistants.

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

[zernio]: https://zernio.com
