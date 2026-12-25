"""Auto best clips: one switch that has a person's own livestreams recorded and clipped by themselves.

SULUBOT, which YouTube tells for certain when its streamer is live, passes that on (said_live), so nothing has to be
guessed from YouTube's pages. live.watch_loop goes on looking by itself as before, for everyone without SULUBOT."""
import re
import threading
import time

from . import ai, alerts, brain, config, creators, ctx, jobs, live, media, storage, transcribe

CHANNEL = re.compile(r"UC[\w-]{2,40}")
# what a new streamer gets, and one whose own setting is still SuluClip's usual one
BEST = {"min_score": 78, "live_per_hour": 6, "decide_mode": "either", "min_gap_min": 3, "must_clip_min": 45}
FIRST_VIDEO = "https://www.youtube.com/watch?v=jNQXAC9IVRw"        # YouTube's oldest video: always there, 19 seconds
_yt: dict = {"at": 0.0, "ok": None}
_on_air: dict = {}                                                 # streamer -> the video SULUBOT last said is live
_last: dict = {}                                                   # account -> what happened at the last try
_busy = threading.Lock()


def _note(ok, text):
    _last[ctx.uid()] = {"ok": ok, "text": text, "at": time.time()}


def find(channel="") -> dict | None:
    """The streamer this account's switch is about: the one with this YouTube channel, else the one it was set up for."""
    mine = creators.all_creators()
    if channel:
        return next((c for c in mine if c.get("yt_id") == channel or channel in str((c.get("channels") or {}).get("youtube") or "")), None)
    return next((c for c in mine if c.get("yt_id")), None)


def turn_on(channel: str, name: str) -> dict:
    if not CHANNEL.fullmatch(channel or ""):
        raise ValueError("Connect your YouTube channel in SULUBOT first.")
    link, name = f"https://www.youtube.com/channel/{channel}", " ".join(str(name or "").split())[:60] or "My channel"
    c = find(channel) or next((x for x in creators.all_creators() if x["name"].casefold() == name.casefold() and (x.get("channels") or {}).get("youtube")), None)
    if not c:
        c = creators.create({"name": name, "channels": {"youtube": link}, "channel": link, **BEST})
    c = creators.update(c["id"], {"yt_id": channel, "auto_watch": True, **{k: v for k, v in BEST.items() if c.get(k) == creators.DEFAULTS[k]}})
    if c.pop("skip_stream", None) or c.pop("skip_video", None):
        creators._write(c)
    creators.log(c["id"], "Auto best clips was switched on")
    return c


def turn_off():
    c = find()
    if c:
        creators.update(c["id"], {"auto_watch": False})


def said_live(channel: str, video: str) -> dict:
    """SULUBOT is in this channel's live chat right now. Told again every minute, so a recording that couldn't start,
    or that broke off, is tried again. A stream the person stopped by hand is left alone."""
    c = find(channel) if CHANNEL.fullmatch(channel or "") else None
    if not c or not c.get("auto_watch") or not re.fullmatch(r"[\w-]{11}", video or ""):
        return {"ok": False, "why": "off"}
    _on_air[c["id"]] = video
    if c["id"] in live.RESUMING or live.active_for(c["id"]):
        return {"ok": True, "recording": True}
    url = f"https://www.youtube.com/watch?v={video}"
    if c.get("skip_stream") and c.get("skip_video") != video:
        if c.get("skip_video"):                          # stopped by hand on an earlier stream; this is a new one
            c.pop("skip_stream")
            c.pop("skip_video")
        else:                                            # stopped before SULUBOT said which stream it was: this one
            c["skip_video"] = video
        creators._write(c)
    if c.get("skip_video") == video or any(j.get("creator") == c["id"] and (j.get("source") or {}).get("url") == url
                                           and str(j.get("stage") or "").startswith("Stopped") for j in jobs.list_jobs()):
        return {"ok": False, "why": "stopped"}
    if live._start_wait(ctx.uid(), url):
        return {"ok": False, "why": "waiting"}
    if not _busy.acquire(blocking=False):
        return {"ok": False, "why": "waiting"}
    try:
        brain.require_ai()
        if not media.youtube_paused():
            live.resolve(url)                            # asked first, so a stream that can't be opened leaves no empty recording
            _yt.update(at=time.time(), ok=True)
        live.start_session(c, url)
    except (ValueError, live.NotLive) as e:
        if isinstance(e, live.NotLive):
            live._start_failed(ctx.uid(), url)
            if str(e) == media.YT_BLOCKED:
                _yt.update(at=time.time(), ok=False)
        if (_last.get(ctx.uid()) or {}).get("text") != str(e):      # said once, not every minute
            creators.log(c["id"], f"Your live couldn't be recorded: {e}")
            alerts.notify(f"your live couldn't be recorded: {e}")
        _note(False, str(e))
        return {"ok": False, "why": str(e)}
    finally:
        _busy.release()
    _note(True, "Your live is being recorded.")
    creators.log(c["id"], "SULUBOT saw you go live: recording started automatically")
    alerts.notify(f"{c['name']} went live on YouTube, recording started.")
    return {"ok": True, "started": True}


def test_youtube() -> bool | None:
    """Does YouTube let this server watch videos? Asked at most every five minutes. None: couldn't be found out."""
    if time.time() - _yt["at"] < 300:
        return _yt["ok"]

    def look(extra):
        import yt_dlp
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "noplaylist": True, "logger": live._Quiet(), "socket_timeout": 20, **extra}) as y:
            return y.extract_info(FIRST_VIDEO, download=False)
    try:
        ok = bool(media._yt(FIRST_VIDEO, look))
    except media.YouTubeBlocked:
        ok = False
    except Exception:  # noqa: BLE001
        ok = None
    _yt.update(at=time.time(), ok=ok)
    return ok


def status() -> dict:
    c, checks = find(), []
    s = live.active_for(c["id"]) if c else None
    checks.append({"k": "ai", "ok": bool(config.ai_ready() and not ai.problem["text"]),
                   "text": "The AI is ready." if config.ai_ready() and not ai.problem["text"] else ai.problem["text"] or "The AI isn't set up yet, so nothing can pick clips."})
    speech = bool(transcribe.REMOTE or transcribe.model_ready())
    checks.append({"k": "speech", "ok": speech, "text": "Speech is written down on this server." if speech else "The speech model is missing. Add it in Settings, Speech models."})
    ok = False if media.youtube_paused() else _yt["ok"]
    checks.append({"k": "youtube", "ok": ok, "text": "YouTube lets this server watch your live." if ok else "Not tried yet. Press Check now." if ok is None else
                   "YouTube is refusing this server right now, so your live can't be recorded here. SuluClip tries again by itself. Streaming to Twitch or Kick at the same time helps: add that channel to your streamer, and it is recorded from there."})
    st = storage.info(False)
    checks.append({"k": "space", "ok": not st["full"], "text": f"{st['free_gb']:g} GB free." if not st["full"] else f"Only {st['free_gb']:g} GB free. Switch on auto clean below."})
    mine = [j for j in jobs.list_jobs() if c and j.get("creator") == c["id"] and j.get("kind") == "live"]
    newest = max(mine, key=lambda j: j.get("created") or 0, default=None)
    best = _ranked(newest)[:5]
    return {"on": bool(c and c.get("auto_watch")), "name": c["name"] if c else "", "creator": c["id"] if c else "", "checks": checks, "last": _last.get(ctx.uid()),
            "recording": {"job": s.job["id"], "seconds": round(s.samples / live.SR), "clips": sum(1 for k in s.job["clips"] if k.get("status") not in ("dropped", "error")), "checks": s.checks} if s else None,
            "best": [{"job": newest["id"], "clip": k["id"], "title": k.get("title") or k.get("hook") or "Clip", "score": k.get("score"), "cover": k.get("cover"), "file": k.get("file"), "version": k.get("version", 0)} for k in best],
            "failed": newest["error"] if newest and newest.get("status") == "error" and newest.get("error") else ""}


def rank(clip) -> float:
    """How good a clip is next to the others of its stream: the words first, how loud chat and voice got second."""
    return float(clip.get("score") or 0) + 0.2 * float((clip.get("judges") or {}).get("reaction") or 0)


def crown(job) -> dict:
    """The three best clips of a recording: {clip id: 1, 2 or 3}. Only finished ones count."""
    return {c["id"]: n for n, c in enumerate(_ranked(job)[:3], 1)}


def _ranked(job) -> list:
    return sorted((c for c in (job or {}).get("clips", []) if c.get("status") == "done" and (c.get("score") or 0) > 0), key=rank, reverse=True)
