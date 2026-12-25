# Working on SuluClip

A short map for contributors and AI coding assistants.

## Installing or updating SuluClip for someone

**Before installing, ask the person where to put it**, and suggest a short, permanent folder: `C:\suluclip` on
Windows, `~/suluclip` on a Mac or Linux. Do not just clone into the folder you happen to be running in: AI assistants
often run in a temporary, scratch or session workspace, which gets deleted, and whose path is long enough that
Windows cannot load the speech library (Windows can't open files whose full path is over 260 characters; the error
is "DLL load failed ... The filename or extension is too long"). Tell the person where you put it.

**When updating**, look at where SuluClip is first. If its folder path is long (roughly over 100 characters) or inside
a temporary or assistant workspace, ask the person whether to move it to `C:\suluclip` (or `~/suluclip`) as part of the
update. Moving is safe when done like this: clone the latest version into the new folder, copy over `.env`,
`storage.json` and the `data` folder if there is one (the videos and clips; `storage.json` may point to a data folder
elsewhere, which then stays where it is), install the requirements, start it from the new folder, check the clips
are there, and only then offer to delete the old folder. Never delete anything without asking.

## Run and test

- Run: `python -m studio.server` (settings from `.env`; see `.env.example`). Needs Python 3.11 to 3.13 and `ffmpeg`. On Windows, `SuluClip.bat` runs `start.py`, which sets everything up.
- The English speech model (about 480 MB) downloads by itself on first start; `python -m studio.fetch_model` gets it
  ahead of time. Other spoken languages (Punjabi, Hindi and Urdu, about 188 MB each; Arabic, about 107 MB; Russian, about 170 MB) download only when asked for or when "Auto" (`studio/spoken.py`) finds them in a video,
  in Settings → Speech models or with `python -m studio.fetch_model ar` (or `ru`).
- Tests: `python tests/run.py`. It starts a throwaway copy on a spare port with an empty data folder. Run it
  before and after any change to `studio/`. No keys needed.
- To try a risky change by hand without touching real data:
  `SULUCLIP_DATA=<temp folder> SULUCLIP_PORT=8766 python -m studio.server`.

## Where things are

| File | What it does |
|---|---|
| `studio/server.py` | Every web route, and the gate that runs before each request (who is asking, limits, headers) |
| `studio/config.py` | Every setting, read from environment variables |
| `studio/ai.py` | The only code that talks to an AI service, and the AI settings saved from the dashboard (`ai.json` in the data folder) |
| `studio/brain.py` | The prompts: finding clips, live judging, hooks and titles, caption fixes |
| `studio/usage.py` | The record of AI calls and tokens shown on the AI usage page |
| `studio/zernio.py` | Posting through Zernio with one API key: the recommended way to post; own developer apps stay the alternative |
| `skills/zernio-posting/SKILL.md` | How an AI agent posts SuluClip clips through Zernio |
| `studio/jobs.py` | The video pipeline and the fair queue |
| `studio/live.py` | Live recording and clipping |
| `studio/transcribe.py`, `studio/asr_worker.py` | Speech to text, here or on a second machine, one model per spoken language |
| `studio/fetch_model.py` | The speech models (`MODELS`: one row per spoken language) and downloading them |
| `tools/export_arabic_model.py` | How the Arabic model was converted for sherpa-onnx (run once, on Google Colab) |
| `studio/render.py` | Cutting, layouts and captions (ffmpeg and Pillow) |
| `studio/media.py` | Downloading (yt-dlp), probing, audio |
| `studio/auth.py`, `studio/account.py`, `studio/admin.py` | Sign-in, deleting things, the admin dashboard |
| `studio/db.py` | Database tables (SQLAlchemy core; SQLite or PostgreSQL) |
| `studio/updates.py`, `studio/apply_update.py` | Finding and installing new versions: with git, or with a new setup file (Windows) |
| `site/` | The web version (Vercel, root directory `site`): plain files, no build step, everything runs in the visitor's browser. `js/media.js` reads and writes video, `js/draw.js` draws captions and layouts, `js/ai.js` talks to Gemini with the visitor's own key, `js/hear.js` and `js/hear-worker.js` write captions on the device (Whisper). `tests/site_check.py` uses it in a real browser (workflow: Website); give that workflow the address to check the published site |
| `services/sulubot/` | SuluBot, the YouTube Live chatbot (YouTube only, on purpose): its own program (TypeScript, Node.js) with its own database. Tests: `pnpm test` there. See `docs/SULUBOT.md` |
| `studio/sulubot.py` | The only door between SuluClip and SuluBot: passes the dashboard's requests on, and answers SuluBot's signed ones (clips from chat, AI replies, share links) |
| `web/sulubot.js`, `web/sulubot.css`, `web/sulubot-overlay.html` | The SULUBOT section of the app, and the page OBS overlays show |
| `integrations/obs/bridge.py` | Runs beside OBS on the streamer's computer; calls out, so OBS is never reachable from the internet |
| `SuluClip.bat`, `start.py`, `installer/` | The Windows starter, first-time setup, and what builds SuluClip-Setup.exe |
| `web/index.html` | The whole signed-in app, one file, no build step |

## Rules worth knowing

- **Sign-in is off by default** (`config.ACCOUNTS`): every request then belongs to one built-in owner
  (`auth.local_user()`). With `SULUCLIP_ACCOUNTS=1` it is a normal multi-user site. Both paths are tested.
- **Who is asking** always comes from the session (`ctx.uid()`), never from the request body. Background threads
  set it themselves with `ctx.as_user(...)`.
- **Anything that changes what a user sees must call `ctx.bump()`**. The page polls `/api/sync`, which answers
  from memory when that user's counter has not moved.
- **Text from videos is untrusted**: it goes into prompts through `brain._safe` and out through `brain._text`.
- **Adding an AI provider**: add a row to `PROVIDERS` in `studio/ai.py`. If it speaks the OpenAI chat format that
  is all; otherwise add one function that returns `(parsed JSON, tokens in, tokens out)`.
- **Adding a spoken language**: add a row to `MODELS` in `studio/fetch_model.py`. Any NVIDIA NeMo transducer model
  exported for sherpa-onnx works; its word pieces must mark word starts with `▁`. The language a video is in comes
  from `options["lang"]` (or a creator's `lang`) and is passed to `transcribe.transcribe(..., lang=...)`. Its
  captions are kept as said only if it is in `brain.KEEP_LANGS`; otherwise they are made English. Cyrillic text is
  drawn with a Cyrillic stand-in for any style font that lacks those letters (`render.CYRILLIC_FOR`).
- **Clips are rendered in a short temporary folder** and moved into place (`render.render_clip`): ffmpeg's caption
  step cannot open paths longer than 260 characters on Windows.
- **Secrets** are read from the environment or from files named by `*_FILE` settings. Never write a key, a real
  address or a personal path into a tracked file.
- **Caption languages**: `CAP_LANGS`, `OWN_SCRIPT` and `ROMAN_SPOKEN` in `studio/brain.py`; a language with its own letters also needs a
  font in `render.SCRIPT_FONTS` and, for Roman letters, a speller in `studio/roman.py`.
- **What's new**: write it in `CHANGELOG.md` (the release takes its notes from there). For a release people will notice, rewrite `WN` in `web/index.html` (a short title and one plain
  line each, with a small drawing from `WN_ART`), and set the same date in `WN_VER` and `config.RELEASE`. Everyone then
  sees it once, and the "SuluClip is updated" banner's See what's new opens it.
- **Pages** are plain HTML, CSS and JavaScript. Keep the existing palette, no shadows, and hover states that
  change colour only.
- Comments and messages are written in plain language for people who do not program. Keep that tone.
