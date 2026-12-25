"""Auto clean (studio/clean.py): an account's own times for deleting full videos and clips. Off by default; what is
there when it is switched on gets its full time; kept, planned, shared and unfinished clips stay; other accounts are
never touched. No ffmpeg, no AI."""
import json, os, sys, tempfile, time
from pathlib import Path
os.environ["SULUCLIP_DATA"] = tempfile.mkdtemp(prefix="pc-clean-"); os.environ["DATABASE_URL"] = ""
sys.path.insert(0, ".")
from studio import auth, clean, config, ctx, db, jobs   # noqa: E402
db.init()
fails, H = [], 3600


def check(n, ok, x=""):
    print(("PASS " if ok else "FAIL ") + n + (f"  {x}" if x and not ok else "")); ok or fails.append(n)


u, _ = auth._create("a@example.com", "A", password_hash="x")
v, _ = auth._create("b@example.com", "B", password_hash="x")


def job(uid, clips, kind="video", age=100):
    with ctx.as_user(uid):
        j = jobs.create({"type": "live" if kind == "live" else "upload", "name": "x", "url": "https://www.youtube.com/watch?v=aaaaaaaaaaa"}, {}, enqueue=False, kind=kind)
        d = Path(j["dir"]); (d / "clips").mkdir(parents=True, exist_ok=True)
        j.update(status="done", created=time.time() - age * H, done_at=time.time() - age * H, took=0, clips=[])
        if kind == "live":
            (d / "buffer").mkdir(exist_ok=True); (d / "buffer" / "p01.ts").write_bytes(b"x" * 5000)
        else:
            (d / "source.mp4").write_bytes(b"x" * 9000)
        for n, extra in enumerate(clips):
            c = {"id": f"c{n}", "status": "done", "start": 0.0, "end": 9.0, "file": f"c{n}.mp4", "cover": f"c{n}.jpg", "src": "kept", "made_at": time.time() - age * H, **extra}
            (d / "clips" / c["file"]).write_bytes(b"x" * 1000)
            j["clips"].append(c)
        jobs.save(j)
        return j


def later(uid, hours):
    """As if it had been switched on this long ago."""
    clean._save(uid, {**clean.rules(uid), "since": time.time() - hours * H})


names = lambda j: [c["id"] for c in j["clips"]]
a = job(u.id, [{}, {"keep": True}, {"posts": {"p": {"status": "scheduled"}}}, {"posts": {"p": {"status": "posted"}}}, {}, {"made_at": time.time() - 2 * H}])
other = job(v.id, [{}])
making = job(u.id, [{}, {"status": "rendering"}])
rec, empty, solo = job(u.id, [{}], "live"), job(u.id, []), job(u.id, [{}])
running = job(u.id, [{}], "live"); running["status"] = "live"

check("off by default, nothing goes", clean.run() == {"clips": 0, "bytes": 0} and len(a["clips"]) == 6)
with ctx.as_user(u.id):
    for bad in ((5, 24), (15, 3), ("x", 0)):
        try:
            clean.set_rules(*bad); check(f"{bad} is refused", False)
        except ValueError:
            check(f"{bad} is refused", True)
    r = clean.set_rules(15, 24)
    check("15 hours and 24 hours are saved", (r["video"], r["clip"]) == (15, 24) and json.loads((config.user_dir(u.id) / "clean.json").read_text())["clip"] == 24)
check("nothing goes at the moment it is switched on", clean.run()["clips"] == 0 and jobs.expire_videos() == 0 and (Path(a["dir"]) / "source.mp4").exists())
with ctx.as_user(u.id):
    got = jobs.public(a)["clips"]
    check("a clip says when it goes", got[0]["until"] and abs(got[0]["until"] - time.time() - 24 * H) < 60, got[0].get("until"))
    check("a kept one doesn't", got[1]["until"] is None)
    check("the summary counts them", clean.info()["clips"] >= 3 and clean.info()["next"], clean.info())
    (config.user_dir(u.id) / "sulubot_shares.json").write_text(json.dumps({"h": {"job": a["id"], "clip": "c4", "until": time.time() + 99}}))

later(u.id, 16)
n = jobs.expire_videos(); clean.run()
check("after 15 hours the full videos go", n >= 1 and not (Path(a["dir"]) / "source.mp4").exists() and not (Path(empty["dir"]) / "source.mp4").exists(), n)
check("...and what a recording left behind", not (Path(rec["dir"]) / "buffer").exists())
check("...never of one still recording", (Path(running["dir"]) / "buffer").exists())
check("...nor while a clip is being made", (Path(making["dir"]) / "source.mp4").exists())
check("...the clips are still there", len(a["clips"]) == 6 and jobs.get is not None)
later(u.id, 25)
got = clean.run()
check("after 24 hours the clips go, but not kept, planned, shared or newer ones", names(a) == ["c1", "c2", "c4", "c5"], names(a))
check("...with their files", not (Path(a["dir"]) / "clips" / "c0.mp4").exists() and (Path(a["dir"]) / "clips" / "c1.mp4").exists())
check("a video with nothing left goes as well", solo["id"] not in jobs._jobs and empty["id"] not in jobs._jobs and rec["id"] not in jobs._jobs)
check("one still being made is left alone", names(making) == ["c0", "c1"])
check("one still recording is left alone", names(running) == ["c0"])
check("the other account is untouched", names(other) == ["c0"] and (Path(other["dir"]) / "source.mp4").exists())
check("what was freed is counted", clean.rules(u.id)["gone"] == 4 - 1 + 1 and clean.rules(u.id)["freed"] > 0, clean.rules(u.id))
with ctx.as_user(v.id):
    check("nobody can keep someone else's clip", clean.keep(a["id"], "c1", False) is False)
with ctx.as_user(u.id):
    check("let go again, a clip gets its full time", clean.keep(a["id"], "c1", False) and clean.run()["clips"] == 0 and "c1" in names(a))
    s = clean.rules()["since"]
    clean.set_rules(24, 72)
    check("a longer time keeps the old start", clean.rules()["since"] == s)
    clean.set_rules(15, 24)
    check("a shorter one counts from now", time.time() - clean.rules()["since"] < 5)
    clean.set_rules(0, 0)
    check("switched off, nothing has an end", clean.clip_due(a, a["clips"][0]) is None and clean.video_due(a) is None)
print("ALL PASS" if not fails else f"FAILED: {', '.join(fails)}")
sys.exit(1 if fails else 0)
