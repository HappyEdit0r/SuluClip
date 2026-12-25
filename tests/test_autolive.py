"""Auto best clips (studio/autolive.py): one switch, and SULUBOT saying "live" starts the recording. A stream stopped
by hand stays stopped, a failed start waits, and the best clips are marked at the end. No site and no ffmpeg."""
import os, sys, tempfile, time
os.environ["SULUCLIP_DATA"] = tempfile.mkdtemp(prefix="pc-autolive-"); os.environ["DATABASE_URL"] = ""
sys.path.insert(0, ".")
from studio import auth, autolive, brain, creators, ctx, db, jobs, live, media   # noqa: E402
db.init()
fails, CH, A, B = [], "UC" + "a" * 22, "aaaaaaaaaaa", "bbbbbbbbbbb"


def check(n, ok, x=""):
    print(("PASS " if ok else "FAIL ") + n + (f"  {x}" if x and not ok else "")); ok or fails.append(n)


started, running, cannot = [], {}, []


def start(c, url):
    j = jobs.create({"type": "live", "url": url, "name": "l"}, {}, enqueue=False, creator=c["id"], kind="live")
    j.update(status="live", stage="Recording"); started.append(url)
    running[c["id"]] = type("S", (), {"job": j, "samples": 16000 * 60, "checks": 2})()


def resolve(url, h=720):
    if cannot:
        raise live.NotLive(cannot[0])
    return {}


live.start_session, live.resolve, live.active_for, brain.require_ai = start, resolve, lambda c: running.get(c), lambda: None
u, _ = auth._create("a@example.com", "A", password_hash="x")
v, _ = auth._create("b@example.com", "B", password_hash="x")
with ctx.as_user(u.id):
    check("off: SULUBOT's word starts nothing", autolive.said_live(CH, A)["ok"] is False and not started)
    try:
        autolive.turn_on("nonsense", "x"); check("a made-up channel is refused", False)
    except ValueError:
        check("a made-up channel is refused", True)
    c = autolive.turn_on(CH, "Happy Gaming")
    check("switching on makes the streamer with the best settings", c["auto_watch"] and c["yt_id"] == CH and all(c[k] == x for k, x in autolive.BEST.items()), c)
    check("...once", autolive.turn_on(CH, "Happy Gaming")["id"] == c["id"] and len(creators.all_creators()) == 1)
    creators.update(c["id"], {"min_score": 90})
    check("a setting someone changed is left alone", autolive.turn_on(CH, "x")["min_score"] == 90)
    check("another channel's live is not recorded", not autolive.said_live("UC" + "b" * 22, A)["ok"] and not started)
    r = autolive.said_live(CH, A)
    check("live: it records that very stream", r.get("started") and started == [f"https://www.youtube.com/watch?v={A}"], r)
    check("told again: one recording", autolive.said_live(CH, A).get("recording") and len(started) == 1)
    check("the page shows it", autolive.status()["on"] and autolive.status()["recording"]["seconds"] == 60)
    # stopped by hand: as /api/live/{jid}/stop with auto=skip does it
    j = running.pop(c["id"]).job; j.update(status="done", stage="Stopped by you")
    x = creators.get(c["id"]); x.update(skip_stream=True, skip_video=autolive._on_air[c["id"]]); creators._write(x)
    check("stopped by hand: not started again", autolive.said_live(CH, A)["why"] == "stopped" and len(started) == 1)
    x = creators.get(c["id"]); x.pop("skip_stream"); creators._write(x)
    check("...also when the page check wrongly thought the stream was over", autolive.said_live(CH, A)["why"] == "stopped")
    x.update(skip_stream=True); creators._write(x)
    check("the next stream is recorded", autolive.said_live(CH, B).get("started") and not creators.get(c["id"]).get("skip_stream"))
    running.clear(); jobs._jobs.clear(); jobs._by_user.clear()
    cannot.append(media.YT_BLOCKED)
    r = autolive.said_live(CH, "ccccccccccc")
    yt = next(k for k in autolive.status()["checks"] if k["k"] == "youtube")
    check("YouTube refusing: says so, and leaves no empty recording", not r["ok"] and yt["ok"] is False and autolive.status()["last"]["ok"] is False and not jobs.list_jobs(), (r, yt))
    check("...and waits before trying again", autolive.said_live(CH, "ccccccccccc")["why"] == "waiting")
    cannot.clear()
    autolive.turn_off()
    check("switched off", autolive.said_live(CH, "ddddddddddd")["why"] == "off" and not autolive.status()["on"])
    job = {"clips": [{"id": str(n), "status": "done", "score": s, "judges": {"reaction": r}} for n, (s, r) in enumerate([(80, 90), (95, 0), (70, 10), (84, 20), (0, None)])] + [{"id": "x", "status": "dropped", "score": 99}]}
    check("the three best finished clips, best first", autolive.crown(job) == {"0": 1, "1": 2, "3": 3}, autolive.crown(job))
with ctx.as_user(v.id):
    check("another account sees nothing of it", autolive.find() is None and autolive.status()["creator"] == "")
print("ALL PASS" if not fails else f"FAILED: {', '.join(fails)}")
sys.exit(1 if fails else 0)
