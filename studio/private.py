"""Private access: you and one more person use this SuluClip from your phones and other computers, each with an own sign-in.

Switched on, everybody signs in (also on this computer), nobody can make an account by themselves, and each person sees only
their own videos. The account you already had here becomes yours, with everything in it. SuluClip still only listens on this
computer: the way in from outside is Tailscale (a private network of your own devices; both people sign in to it), never an
open door on the internet. Its public kind, "Funnel", is refused.

What is kept: private.json in the data folder ({"on": true}); the people are ordinary accounts (auth.py)."""
import json
import os
import secrets
import shutil
import subprocess
import time
from pathlib import Path

import sqlalchemy as sa

from . import auth, config, db

MOST = 2                 # you and one more
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _save(on: bool):
    f = config.DATA_DIR / "private.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps({"on": on}), encoding="utf-8")
    tmp.replace(f)


def people() -> list:
    with db.engine.connect() as c:
        rows = c.execute(sa.select(db.users).order_by(db.users.c.created_at)).all()
    return [{"id": u.id, "name": u.name, "email": u.email, "owner": bool(u.is_admin), "last_seen": u.last_seen,
             "ready": bool(u.password_hash)} for u in rows]


def _check(email: str, password: str) -> str:
    email = str(email or "").strip().lower()
    if not auth.EMAIL_RE.match(email) or email.endswith("@localhost"):
        raise auth.AuthError("Enter a valid email address.")
    auth._check_password_rules(str(password or ""))
    return email


def turn_on(name: str, email: str, password: str) -> None:
    """Give the owner's account (the one everything here belongs to) an email and a password, and ask for a sign-in from
    the next start on. Its id stays, so its videos, streamers, styles and connected accounts stay where they are."""
    if config.ACCOUNTS:
        raise auth.AuthError("Sign-in is already on.")
    email = _check(email, password)
    me = auth.local_user()
    with db.engine.begin() as c:
        if c.execute(sa.select(db.users.c.id).where(db.users.c.email == email, db.users.c.id != me.id)).first():
            raise auth.AuthError("The other person already has that email.")
        c.execute(db.users.update().where(db.users.c.id == me.id).values(
            email=email, name=str(name or "").strip()[:120] or "Owner", password_hash=auth.hash_password(password), is_admin=True, disabled=False))
    auth.mark_verified(me.id)
    auth.forget(me.id)
    _save(True)


def add(name: str, email: str, password: str) -> dict:
    """The other person's account, made by the owner: a normal one, without the settings of this computer."""
    email = _check(email, password)
    if len(people()) >= MOST:
        raise auth.AuthError("Only you and one more person can use this SuluClip. Remove the other account first.")
    u, _ = auth.signup(email, password, str(name or ""), invited=True)
    auth.mark_verified(u.id)
    return auth.public(u)


def new_password(uid: str, password: str) -> None:
    """Set by the owner for the other person, who is then signed out everywhere."""
    auth._check_password_rules(str(password or ""))
    with db.engine.begin() as c:
        c.execute(db.users.update().where(db.users.c.id == uid).values(password_hash=auth.hash_password(password)))
        c.execute(db.sessions.delete().where(db.sessions.c.user_id == uid))
    auth.forget(uid)


def turn_off() -> None:
    """No more sign-in from the next start on, and the way in from outside is closed first. Both people's things stay."""
    if tailscale_there():
        unshare()
        if status()["sharing"]:
            raise RuntimeError("Tailscale still lets devices in. Switch off sharing first.")
    _save(False)


# ---------------------------------------------------------------- the owner's own programs on this computer
def local_key() -> str:
    """A password made up once, kept in the data folder, that only programs of this Windows account can read: with it the
    SuluClip icon can close an old version, and the SuluAI files can start and stop the engine, while sign-in is on."""
    f = config.DATA_DIR / "app.key"
    try:
        k = f.read_text(encoding="utf-8").strip()
        if len(k) >= 40:
            return k
    except OSError:
        pass
    k = secrets.token_urlsafe(32)
    f.write_text(k, encoding="utf-8")
    try:
        os.chmod(f, 0o600)
    except OSError:
        pass
    return k


# ---------------------------------------------------------------- Tailscale
def _program() -> str:
    found = shutil.which("tailscale")
    if found:
        return found
    for root in (os.environ.get("PROGRAMFILES"), os.environ.get("PROGRAMFILES(X86)")):
        p = Path(root or "/nowhere") / "Tailscale" / "tailscale.exe"
        if p.is_file():
            return str(p)
    return ""


def tailscale_there() -> bool:
    return bool(_program())


def _ask(*args, wait: int = 15) -> tuple:
    try:
        r = subprocess.run([_program(), *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=wait, creationflags=NO_WINDOW)
        return r.returncode, r.stdout, r.stderr
    except subprocess.TimeoutExpired as e:             # it waits for something to be allowed, and has said where
        say = lambda x: x.decode("utf-8", "replace") if isinstance(x, bytes) else x or ""         # noqa: E731
        return -1, say(e.stdout), say(e.stderr)
    except OSError as e:
        return -1, "", str(e)


def _json(*args) -> dict:
    code, out, _ = _ask(*args)
    try:
        d = json.loads(out) if code == 0 and out.strip() else {}
    except ValueError:
        d = {}
    return d if isinstance(d, dict) else {}


def status() -> dict:
    """What Tailscale says: is it here, signed in, does it lead to this SuluClip, and is anything of it public?"""
    if not tailscale_there():
        return {"installed": False, "signed_in": False, "address": "", "sharing": False, "public": False}
    s = _json("status", "--json")
    name = str((s.get("Self") or {}).get("DNSName") or "").rstrip(".")
    sv = _json("serve", "status", "--json")
    to = f":{config.PORT}"
    ours = [host for host, w in (sv.get("Web") or {}).items() for h in ((w or {}).get("Handlers") or {}).values() if str((h or {}).get("Proxy", "")).rstrip("/").endswith(to)]
    return {"installed": True, "signed_in": s.get("BackendState") == "Running", "address": f"https://{name}" if name else "",
            "sharing": bool(ours), "public": any((sv.get("AllowFunnel") or {}).get(h) for h in ours)}


def share() -> dict:
    """Let your own Tailscale devices reach this SuluClip. Only with sign-in on, and never where the internet can."""
    import re
    if not config.ACCOUNTS:
        raise RuntimeError("Switch on sign-in first. SuluClip is never shared without it.")
    s = status()
    if not s["installed"]:
        raise RuntimeError("Tailscale isn't on this computer yet. Install it from tailscale.com and sign in, then press this again.")
    if not s["signed_in"]:
        raise RuntimeError("Open Tailscale on this computer and sign in, then press this again.")
    code, out, err = _ask("serve", "--bg", str(config.PORT), wait=25)
    s = status()
    if s["public"]:
        unshare()
        raise RuntimeError("Tailscale Funnel is on for this address, which would put SuluClip on the open internet. Switch Funnel off in Tailscale, then try again.")
    if not s["sharing"]:
        link = re.search(r"https://login\.tailscale\.com/\S+", out + err)
        raise RuntimeError(f"Tailscale wants you to allow this once. Open {link.group(0)} , then press this again." if link else
                           "Tailscale didn't do it. " + (err or out).strip()[:200])
    return s


def unshare() -> dict:
    _ask("serve", "--https=443", "off")
    return status()


def restart_soon() -> None:
    """Start again with the new setting: this one ends, a new one takes its place."""
    import threading

    from . import engine, updates

    def go():
        time.sleep(1.0)                          # the page gets its answer first
        engine.stop()
        updates._start_new()
    threading.Thread(target=go, daemon=True, name="restart").start()
