<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/brand/logo-light.svg">
    <img src="web/brand/logo.svg" alt="SuluClip" width="360">
  </picture>
</p>

<h3 align="center">Long videos and live streams in. Captioned vertical clips out.</h3>

<p align="center">
  Free and open source. Runs on your own computer, with its own AI. No key needed.
</p>

<p align="center">
  <a href="https://github.com/HappyEdit0r/SuluClip/releases/latest"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp; <a href="docs/GUIDE.md">Guide</a>
  &nbsp;·&nbsp; <a href="CHANGELOG.md">What's new</a>
</p>

<p align="center"><img src="docs/home.jpg" alt="SuluClip's home page: paste a link or drop in videos" width="860"></p>

## Start in three steps

1. **[Download SuluClip-Setup.exe](https://github.com/HappyEdit0r/SuluClip/releases/latest)** and run it. If Windows says it doesn't know the app, choose
   **More info → Run anyway**: the file isn't signed. It asks before installing Python or ffmpeg if you don't have them.
2. In SuluClip, open the **AI** page and set up **SULU AI Engine** with one press (about 2.7 GB, once). It runs on your computer,
   costs nothing and works without the internet. Prefer Google Gemini or another service with your own key? Switch **Local only** off.
3. Paste a YouTube, Twitch or Kick link, or upload a video, and press **Make clips**.

The first start also downloads the speech model (about 480 MB, once).

<details>
<summary><b>Mac, Linux, or without the setup file</b></summary>

**Mac or Linux.** You need Python 3.11, 3.12 or 3.13 and `ffmpeg` (`brew install ffmpeg` or `sudo apt install ffmpeg`).
In the SuluClip folder:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m studio.launch
```

**Windows, from the source.** Put this folder somewhere short, such as `C:\suluclip`, and double-click **SuluClip.bat**.
In a very long folder path Windows can't load the speech model.

**On a server.** [DEPLOY.md](DEPLOY.md) sets it up with Docker, sign-in and HTTPS.

SuluClip opens at http://127.0.0.1:8787, on your computer only.
</details>

## What you get

| | |
|---|---|
| **Finds the moments** | Writes down what is said, asks your AI what a stranger would stop for, and cuts it to 9:16. Tell it in your own words what to look for. |
| **Clips live streams** | Records a stream and clips it while it is still running, from loudness, chat and what is said. |
| **Captions with style** | 23 ready-made looks or your own, word by word, with a hook on top. |
| **Your language** | Understands English, Punjabi, Hindi, Urdu, Arabic and Russian, and finds out which by itself. Captions in Punjabi (ਪੰਜਾਬੀ or Roman), Hindi, Urdu, Hinglish, English and nine more. |
| **Made for gaming** | Finds the facecam and places it over the gameplay. Knows GTA, Fortnite, Minecraft and more, for better titles and tags. |
| **Fix it by hand** | Re-trim in seconds, mark your own moments, or open the Studio for cuts, text, music and sounds. |
| **Posts for you** | YouTube, Instagram, TikTok, X, LinkedIn and Threads: by hand, on a schedule, or as clips are made. |
| **Stays yours** | No sign-in. Videos, clips and keys stay in your own folder; speech is written down on your computer. |

<p align="center"><img src="docs/styles.jpg" alt="Ready-made caption styles" width="860"></p>
<p align="center"><img src="docs/punjabi.jpg" alt="The same clip captioned in Punjabi: Gurmukhi on the left, Roman letters on the right" width="560"></p>

## What it costs

SuluClip is free, and so is SULU AI Engine. Only if you pick an outside AI service do you pay that service for what you use: the **AI**
page shows the count for each video. With [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai) the AI runs on your
own machine, with no key.

## Good to know

- With SULU AI Engine nothing leaves your computer. If you pick an outside AI service, your words, not your video, go to it. The
  exceptions are Gemini listening to a clip's sound, and still frames for
  finding the facecam or the optional [quality review](docs/GUIDE.md#buffered-quality-review-optional).
- Live recording only runs while your computer is on.
- YouTube sometimes refuses a download. SuluClip then shows how to download the video and upload it instead.
- The AI can miss moments or mishear words. Look at a clip before you post it.

## More

[Choose your AI](docs/GUIDE.md#choose-your-ai) · [Connect your accounts](docs/GUIDE.md#posting-your-clips) ·
[Facecam](docs/GUIDE.md#gaming-streams-the-facecam) · [All settings](.env.example) · [Updating](docs/GUIDE.md#updating) ·
[Put it on a server](DEPLOY.md) · [How the code is laid out](AGENTS.md)

## Using it responsibly

Clip videos you made, or have permission to use. You are responsible for the rights to what you download, clip and post, and
for following the terms of the sites you fetch from and post to.

## Licence and credits

[MIT](LICENSE). SuluClip is based on [PeakCut](https://github.com/haziqahmedqasmi/peakcut), an MIT-licensed open-source
project. It is a separate project, not run or endorsed by PeakCut; the PeakCut name and logo belong to that project and are not
used here. Caption fonts are under the SIL Open Font License, except Luckiest Guy and Permanent Marker (Apache 2.0); the licence
texts are in `studio/fonts/`. Speech models and sounds are credited in the [guide](docs/GUIDE.md#how-it-is-built) and in
`studio/library/CREDITS.md`.
