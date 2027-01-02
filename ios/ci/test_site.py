"""For the tests only: starts this repository's own SuluClip on this computer, with one made-up account and one short test
clip in a new, empty folder. The real website is never used. Run from the repository's main folder:
    python ios/ci/test_site.py            (needs requirements.txt and ffmpeg; it stays running)"""
import os
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

PORT = "8799"
os.environ.update(SULUCLIP_DATA=tempfile.mkdtemp(prefix="sulubot-ios-"), DATABASE_URL="", SULUCLIP_ACCOUNTS="1", SULUCLIP_PORT=PORT,
                  SULUCLIP_PUBLIC_URL=f"http://localhost:{PORT}", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0")
sys.path.insert(0, os.getcwd())
from studio import accounts, auth, ctx, db, jobs  # noqa: E402

db.init()
user, _ = auth.signup("test@example.com", "test-password-1", "Test")
with ctx.as_user(user.id):
    accounts.save_settings({"tour_done": True})
    job = jobs.create({"type": "file", "path": "", "name": "stream.mp4"}, {}, enqueue=False)
    folder = Path(job["dir"]) / "clips"
    folder.mkdir(parents=True, exist_ok=True)
    clip, cover = str(folder / "clip01.mp4"), str(folder / "clip01.jpg")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=540x960:d=3:r=30", "-f", "lavfi", "-i", "sine=d=3",
                    "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", "-shortest", clip], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", clip, "-frames:v", "1", cover], check=True)
    job["clips"].append({"id": "clip01", "status": "done", "file": "clip01.mp4", "cover": "clip01.jpg", "title": "Test clip",
                         "start": 0, "end": 3, "score": 90})
    job["status"] = "done"
    jobs.save(job)
db.engine.dispose()
silent = socket.create_server(("localhost", 8797))      # a website that takes the call but never answers, for the loading screen
sys.exit(subprocess.call([sys.executable, "-m", "studio.server"]))
