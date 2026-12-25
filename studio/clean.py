"""Auto clean: an account's own choice to have full videos and clips deleted by themselves after some hours.

Off until the person switches it on. What is there at that moment gets its full time from then, so nothing goes at
once. A clip stays when it is marked Keep, when a post of it is waiting to go out, or while a link to it was shared.
The older setting in Settings, Storage (jobs.keep_hours) is for the whole server and only about full videos."""
import json
import shutil
import threading
import time
import traceback
from pathlib import Path

from . import config, ctx

VIDEO_HOURS = (0, 15, 24, 72, 168)
CLIP_HOURS = (0, 24, 72, 168)
FINISHED = ("done", "error", "cancelled")
OFF = {"video": 0, "clip": 0, "since": 0.0, "freed": 0, "gone": 0}
_mem: dict = {}
_lock = threading.Lock()


def _file(uid) -> Path:
    return config.user_dir(uid) / "clean.json"


def rules(uid=None) -> dict:
    """{video, clip: hours, 0 for never; since: when it was switched on; freed: bytes; gone: clips} of one account."""
    uid = uid or ctx.uid()
    if uid not in _mem:
        try:
            d = json.loads(_file(uid).read_text(encoding="utf-8"))
            _mem[uid] = {**OFF, **{k: type(OFF[k])(d.get(k) or 0) for k in OFF}}
        except (OSError, ValueError, AttributeError, TypeError):
            _mem[uid] = dict(OFF)
    return _mem[uid]


def _save(uid, r: dict):
    f = _file(uid)
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(r), encoding="utf-8")
    tmp.replace(f)
    _mem[uid] = r


def set_rules(video, clip) -> dict:
    video, clip = int(video or 0), int(clip or 0)
    if video not in VIDEO_HOURS or clip not in CLIP_HOURS:
        raise ValueError("Pick one of the choices.")
    uid = ctx.uid()
    with _lock:
        old = rules(uid)
        # a shorter time than before starts counting now, so nothing is deleted the moment a button is pressed
        sooner = any(new and (not was or new < was) for new, was in ((video, old["video"]), (clip, old["clip"])))
        _save(uid, {**old, "video": video, "clip": clip, "since": time.time() if sooner else old["since"]})
    ctx.bump()
    return rules(uid)


def _done_at(job) -> float:
    if job.get("kind") == "live":
        return float(job.get("created") or 0) + float(job.get("duration") or 0)
    return float(job.get("done_at") or (float(job.get("created") or 0) + float(job.get("took") or 0)))


def video_due(job):
    """When this account's own rule deletes the full video of a finished job (seconds), or None."""
    r = rules(job["user"]) if job.get("user") else OFF
    return max(_done_at(job), r["since"]) + r["video"] * 3600 if r["video"] else None


def _shared(uid) -> set:
    try:
        d = json.loads((config.user_dir(uid) / "sulubot_shares.json").read_text(encoding="utf-8"))
        return {(v.get("job"), v.get("clip")) for v in d.values() if v.get("until", 0) > time.time()}
    except (OSError, ValueError, AttributeError):
        return set()


def why_kept(job, clip, shared=None) -> str:
    """Why a clip is never deleted by itself, or empty."""
    if clip.get("keep"):
        return "kept"
    if any(p.get("status") in ("scheduled", "posting") for p in (clip.get("posts") or {}).values()):
        return "waiting to be posted"
    if (job["id"], clip["id"]) in (_shared(job["user"]) if shared is None else shared):
        return "shared"
    return ""


def clip_due(job, clip, shared=None):
    """When this clip is deleted by itself (seconds), or None."""
    r = rules(job["user"]) if job.get("user") else OFF
    if not r["clip"] or clip.get("status") not in ("done", "error") or why_kept(job, clip, shared):
        return None
    return max(float(clip.get("made_at") or 0) or _done_at(job), r["since"]) + r["clip"] * 3600


def _size(d: Path) -> int:
    n = 0
    for f in d.rglob("*") if d.is_dir() else []:
        try:
            n += f.stat().st_size if f.is_file() else 0
        except OSError:
            pass
    return n


def _one(job, r, shared) -> int:
    """Clean one job. Returns how many clips went."""
    from . import account, jobs, live
    now, n = time.time(), 0
    if job.get("status") not in FINISHED or job["id"] in live.SESSIONS or job.get("recover") or job.get("resume") or job.get("remake") \
            or any(c.get("status") in ("queued", "rendering") for c in job.get("clips", [])):
        return 0                                         # still being worked on
    for c in list(job.get("clips", [])):
        due = clip_due(job, c, shared)
        if due and due <= now:
            n += bool(account.delete_clip(job["id"], c["id"]))
    v = video_due(job)
    if v and v <= now:
        if job.get("kind") == "live":                    # pieces of a recording that a restart left behind
            shutil.rmtree(Path(job["dir"]) / "buffer", ignore_errors=True)
        left = [c for c in job.get("clips", []) if c.get("status") != "dropped"]
        if not left:                                     # no clips: the full video goes as well, with nothing cut out of it first
            for f in jobs._source_files(job):
                f.unlink(missing_ok=True)
    if r["clip"]:                                        # nothing left to look at once both times are up
        left = [c for c in job.get("clips", []) if c.get("status") != "dropped"]
        if not left and not jobs._source_files(job) and max(_done_at(job), r["since"]) + r["clip"] * 3600 <= now:
            jobs.delete(job["id"])
    return n


def run() -> dict:
    """Go through every account that switched it on. Full videos of finished work go with jobs.expire_videos."""
    from . import jobs
    out = {"clips": 0, "bytes": 0}
    shared = {}
    for j in jobs.all_jobs():
        uid = j.get("user")
        r = rules(uid) if uid else OFF
        if not (r["clip"] or r["video"]):
            continue
        d = Path(j["dir"])
        try:
            with ctx.as_user(uid):
                before = _size(d)
                n = _one(j, r, shared.setdefault(uid, _shared(uid)))
                got = max(0, before - _size(d))
                if n or got:
                    with _lock:
                        now = rules(uid)
                        _save(uid, {**now, "freed": now["freed"] + got, "gone": now["gone"] + n})
                    out["clips"] += n
                    out["bytes"] += got
        except Exception:  # noqa: BLE001 - tried again at the next pass
            traceback.print_exc()
    return out


def keep(jid, cid, on: bool) -> bool:
    from . import jobs
    job = jobs.get(jid)
    clip = next((c for c in job["clips"] if c["id"] == cid), None) if job else None
    if not clip:
        return False
    clip["keep"] = bool(on)
    if not on:
        clip["made_at"] = time.time()                    # let go again: it gets its full time from now
    jobs.save(job)
    return True


def info() -> dict:
    from . import jobs
    r, sh = rules(), _shared(ctx.uid())
    due = [t for j in jobs.list_jobs() for c in j.get("clips", []) if (t := clip_due(j, c, sh))]
    vids = [t for j in jobs.list_jobs() if (t := jobs.gone_at(j))]
    return {"video": r["video"], "clip": r["clip"], "freed": r["freed"], "gone": r["gone"], "clips": len(due), "videos": len(vids),
            "next": min(due + vids, default=None), "used": sum(_size(Path(j["dir"])) for j in jobs.list_jobs())}
