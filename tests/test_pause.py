"""Pausing a video, going on, trying a failed one again, and one video at a time while the AI runs on this computer."""
import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

TMP = tempfile.mkdtemp(prefix="suluclip-pause-")
os.environ.update(SULUCLIP_DATA=TMP, DATABASE_URL="", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0", SULUCLIP_LOCAL_ONLY="1")
os.environ.pop("SULUCLIP_JOB_WORKERS", None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from studio import auth, db, jobs, load  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


def until(f, secs=8):
    end = time.time() + secs
    while time.time() < end and not f():
        time.sleep(0.02)
    return bool(f())


db.init()
UID = auth.local_user().id
load._force = False
now, most, steps = [0], [0], {}


def work(job):                                      # a video's work: twenty steps, counted where it left off
    now[0] += 1
    most[0] = max(most[0], now[0])
    try:
        jobs._set(job, status="running", stage="Working")
        if job["title"] == "broken" and not steps.get("fixed"):
            raise RuntimeError("The disk was full")
        while steps.get(job["id"], 0) < 20:
            time.sleep(0.02)
            jobs._set(job, progress=steps.get(job["id"], 0) / 20)
            steps[job["id"]] = steps.get(job["id"], 0) + 1
        for c in job["clips"]:
            c["status"] = "done" if c["status"] == "queued" else c["status"]
        jobs._set(job, status="done", stage="Done")
    finally:
        now[0] -= 1


jobs._run_job = work


def add(jid, title="v"):
    d = Path(TMP) / "users" / UID / jid
    d.mkdir(parents=True)
    j = {"id": jid, "user": UID, "dir": str(d), "status": "queued", "stage": "", "kind": "video", "creator": None, "title": title, "created": time.time(),
         "options": {}, "source": {"type": "file"}, "clips": [{"id": "clip01", "status": "queued"}], "error": None}
    jobs._jobs[jid] = j
    jobs.save(j)
    jobs._q.put(("job", jid, None), user=UID)
    return j


for _ in range(3):
    threading.Thread(target=jobs._worker, daemon=True).start()
a, b = add("job-aaaaaaaa"), add("job-bbbbbbbb")
check("the first one starts", until(lambda: steps.get(a["id"], 0) >= 3))
check("the second one waits", b["status"], "queued")
jobs.pause(b)
check("a waiting video is paused at once", b["status"], "paused")
jobs.pause(a)
check("one being made stops at its next step", until(lambda: a["status"] == "paused") and steps[a["id"]] < 20)
kept = steps[a["id"]]
time.sleep(0.4)
check("and stays stopped", (a["status"], steps[a["id"]], b["status"]), ("paused", kept, "paused"))
saved = json.loads((Path(a["dir"]) / "job.json").read_text(encoding="utf-8"))
check("written down, so it is still paused after a restart", (saved["status"], saved["resume"], "pause_asked" in saved), ("paused", True, False))
jobs._load_file(Path(a["dir"]) / "job.json", UID)
a = jobs._jobs[a["id"]]
check("read back: paused, its clip still to be made", (a["status"], a["clips"][0]["status"]), ("paused", "queued"))
jobs.carry_on(a)
jobs.carry_on(b)
check("both go on to the end", until(lambda: a["status"] == b["status"] == "done", 15), True)
check("never two at a time", most[0], 1)
c = add("job-cccccccc", "broken")
check("one that fails says so", until(lambda: c["status"] == "error"))
steps["fixed"] = 1
jobs.carry_on(c)
check("and can be tried again", until(lambda: c["status"] == "done") and c["error"] is None and c["clips"][0]["status"] == "done")
for f in (jobs.pause, jobs.carry_on):
    try:
        f(c)
        check("a finished video can't be", False)
    except ValueError as e:
        check(f"a finished video: {e}", True)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
os._exit(bool(bad))
