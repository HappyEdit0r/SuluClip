"""Private access: the owner keeps everything, one more person can be added, nobody else gets in, from here or from outside."""
import json
import os
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

PHASE = sys.argv[1] if len(sys.argv) > 1 else ""
TMP = os.environ["PRIV_TMP"] if PHASE else tempfile.mkdtemp(prefix="suluclip-private-")
os.environ.update(SULUCLIP_DATA=TMP, PRIV_TMP=TMP, DATABASE_URL="", SULUCLIP_ACCOUNTS="0", SULUCLIP_FETCH_MODEL="0", SULUCLIP_UPDATE_CHECK="0",
                  SULUCLIP_LOCAL_ONLY="1", SULUCLIP_VERIFY_EMAIL="1", SULUCLIP_PUBLIC_URL="", SULUCLIP_SMTP_HOST="", GOOGLE_CLIENT_ID="", GOOGLE_CLIENT_SECRET="")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from fastapi.testclient import TestClient  # noqa: E402

from studio import auth, config, db, private, server  # noqa: E402

bad = []


def check(what, got, want=True):
    print(("  ok    " if got == want else "  FAIL  ") + what + ("" if got == want else f": {got!r}, not {want!r}"))
    if got != want:
        bad.append(what)


db.init()
restarts = []
private.restart_soon = lambda: restarts.append(1)
fake = Path(TMP) / "ts.json"


def tailscale(*args, wait=15):                       # a stand-in for the Tailscale program
    s = json.loads(fake.read_text()) if fake.exists() else {"serve": False, "funnel": False}
    if args[:2] == ("status", "--json"):
        return 0, json.dumps({"BackendState": "Running", "Self": {"DNSName": "laptop.tail1234.ts.net."}}), ""
    if args[:3] == ("serve", "status", "--json"):
        h = "laptop.tail1234.ts.net:443"
        return 0, json.dumps({"Web": {h: {"Handlers": {"/": {"Proxy": f"http://127.0.0.1:{config.PORT}"}}}}, "AllowFunnel": {h: s["funnel"]}} if s["serve"] else {}), ""
    s["serve"] = args[-1] != "off"
    fake.write_text(json.dumps(s))
    return 0, "", ""


private._program = lambda: "tailscale"
private._ask = tailscale
server._in_docker = lambda: False      # an ordinary computer, also when these tests run in a container
HERE = {"Origin": "http://127.0.0.1:8787", "Host": "127.0.0.1:8787"}
FAR = {"Origin": "https://laptop.tail1234.ts.net", "Host": "laptop.tail1234.ts.net", "X-Forwarded-For": "100.64.0.9", "X-Forwarded-Proto": "https"}
new = lambda: TestClient(server.app, base_url="http://127.0.0.1:8787", client=("127.0.0.1", 50000), follow_redirects=False)      # noqa: E731
OWNER, SISTER = {"name": "Me", "email": "Me@Example.com", "password": "owner-pass-123"}, {"name": "Sister", "email": "sis@example.com", "password": "sister-pass-123"}

if not PHASE:
    c = new()
    check("without sign-in, this computer gets in", c.get("/api/status", headers=HERE).status_code, 200)
    for name, h in (("its Tailscale name", FAR), ("a faked local name through a tunnel", {**HERE, "X-Forwarded-For": "100.64.0.9"}),
                    ("a faked local name with Tailscale's own mark", {**HERE, "Tailscale-User-Login": "x@y.z"}), ("Funnel", {**HERE, "Tailscale-Funnel-Request": "?1"})):
        check(f"without sign-in, nobody gets in by {name}", c.get("/api/status", headers=h).status_code, 403)
    server._in_docker = lambda: True
    check("not offered in a container", c.get("/api/private", headers=HERE).status_code, 409)
    server._in_docker = lambda: False
    check("it can't be shared without sign-in", c.post("/api/private/share", json={}, headers=HERE).status_code, 400)
    uid = auth.local_user().id
    (config.user_dir(uid) / "mine.txt").write_text("my videos")
    check("a weak password is refused", c.post("/api/private/on", json={**OWNER, "password": "123"}, headers=HERE).status_code, 400)
    r = c.post("/api/private/on", json=OWNER, headers=HERE)
    check("sign-in is switched on, then SuluClip starts again", (r.status_code, r.json(), restarts), (200, {"restarting": True}, [1]))
    (Path(TMP) / "uid").write_text(uid)
    code = subprocess.run([sys.executable, __file__, "on"], env=os.environ).returncode
    sys.exit(code or bool(bad))

if PHASE == "on":
    uid = (Path(TMP) / "uid").read_text()
    a, b = new(), new()
    check("sign-in is on after the start", (config.ACCOUNTS, config.PRIVATE, config.SIGNUP), (True, True, False))
    for h in (HERE, FAR):
        check("nothing without signing in", {p: new().get(p, headers=h).status_code for p in ("/api/status", "/api/jobs", "/api/engine", "/api/private", "/media/x/y.mp4")},
              {"/api/status": 401, "/api/jobs": 401, "/api/engine": 401, "/api/private": 401, "/media/x/y.mp4": 401})
    r = new().post("/api/auth/signup", json={"email": "stranger@example.com", "password": "stranger-123"}, headers=FAR)
    check("a stranger can't make an account", r.status_code, 400)
    check("the sign-up page leads to sign-in", (new().get("/signup", headers=FAR).status_code, new().get("/signup", headers=FAR).headers["location"]), (303, "/login"))
    check("and isn't offered", new().get("/api/public", headers=FAR).json()["signup"], False)
    r = a.post("/api/auth/login", json={"email": "me@example.com", "password": OWNER["password"]}, headers=HERE)
    check("the owner signs in", r.status_code, 200)
    check("and has everything as before", (a.get("/api/status", headers=HERE).json()["user"]["id"] if "id" in r.json()["user"] else auth.owner().id,
                                           (config.user_dir(uid) / "mine.txt").read_text()), (uid, "my videos"))
    check("the wrong password doesn't work", new().post("/api/auth/login", json={"email": "me@example.com", "password": "wrong-wrong-1"}, headers=HERE).status_code, 400)
    r = a.post("/api/private/add", json=SISTER, headers=HERE)
    check("the owner adds one person", (r.status_code, [p["name"] for p in r.json()["people"]]), (200, ["Me", "Sister"]))
    check("but not a third", a.post("/api/private/add", json={**SISTER, "email": "third@example.com"}, headers=HERE).status_code, 400)
    r = b.post("/api/auth/login", json={"email": SISTER["email"], "password": SISTER["password"]}, headers=FAR)
    check("she signs in from her phone, no email to confirm", r.status_code, 200)
    cookie = r.headers["set-cookie"].lower()
    check("with a safe cookie", ("secure" in cookie, "httponly" in cookie), (True, True))
    b.cookies.set(auth.COOKIE, r.headers["set-cookie"].split("=", 1)[1].split(";")[0], domain="127.0.0.1")
    check("she can use SuluClip", b.get("/api/status", headers=FAR).status_code, 200)
    check("she isn't an owner: the engine, keys, sharing and people are closed to her",
          [b.request(m, p, json={}, headers=FAR).status_code for m, p in (("GET", "/api/engine"), ("PUT", "/api/engine"), ("GET", "/api/ai"), ("GET", "/api/private"),
                                                                       ("POST", "/api/private/add"), ("POST", "/api/private/off"), ("GET", "/api/admin/users"))], [404] * 7)
    her = next(p["id"] for p in private.people() if not p["owner"])
    check("each has an own folder", her != uid and config.user_dir(her) != config.user_dir(uid))
    a.cookies.set(auth.COOKIE, a.cookies.get(auth.COOKIE) or "", domain="127.0.0.1")
    check("even the owner changes sharing only at this computer", a.post("/api/private/share", json={}, headers=FAR).status_code in (401, 404, 409))
    r = a.post("/api/private/share", json={}, headers=HERE)
    check("sharing through Tailscale", (r.status_code, r.json()["tailscale"]["sharing"], r.json()["tailscale"]["address"]), (200, True, "https://laptop.tail1234.ts.net"))
    fake.write_text(json.dumps({"serve": False, "funnel": True}))
    r = a.post("/api/private/share", json={}, headers=HERE)
    check("the public kind (Funnel) is refused, and closed again", (r.status_code, "open internet" in r.json()["detail"], json.loads(fake.read_text())["serve"]), (400, True, False))
    fake.write_text(json.dumps({"serve": True, "funnel": False}))
    key = {"X-SuluClip-Local": private.local_key()}
    check("the owner's own programs here can reach the engine", new().get("/api/engine", headers={**HERE, **key}).status_code, 200)
    check("only what they need", new().get("/api/jobs", headers={**HERE, **key}).status_code, 401)
    check("not from outside, even with that key", new().get("/api/engine", headers={**FAR, **key}).status_code, 401)
    check("not with another key", new().get("/api/engine", headers={**HERE, "X-SuluClip-Local": "x" * 43}).status_code, 401)
    if os.name != "nt":
        check("the key's file is for the owner only", stat.S_IMODE((Path(TMP) / "app.key").stat().st_mode), 0o600)
    check("a new password for her", a.post("/api/private/password", json={"id": her, "password": "another-pass-1"}, headers=HERE).status_code, 200)
    check("signs her out", b.get("/api/status", headers=FAR).status_code, 401)
    r = a.post("/api/private/off", json={}, headers=HERE)
    check("switching it off closes the way in first", (r.status_code, json.loads(fake.read_text())["serve"], restarts), (200, False, [1]))
    sys.exit(subprocess.run([sys.executable, __file__, "off"], env=os.environ).returncode or bool(bad))

check("off again: no sign-in here, still the same owner", (config.ACCOUNTS, new().get("/api/status", headers=HERE).status_code, auth.local_user().id), (False, 200, (Path(TMP) / "uid").read_text()))
check("and closed to the outside", new().get("/api/status", headers=FAR).status_code, 403)
print("\nAll good." if not bad else f"\n{len(bad)} failed.")
sys.exit(bool(bad))
