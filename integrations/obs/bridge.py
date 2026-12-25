"""The OBS bridge: a small program for the computer OBS runs on.

It calls out to your SuluClip website and waits there for "save the replay". OBS's own control port is only ever used
from this same computer (127.0.0.1), so it never has to be opened to the internet. It can save replays; it can start or
stop your stream only if you allowed that when you made the key. Needs nothing but Python 3.9 or newer.

    python bridge.py            asks for what it needs the first time, then remembers it
    python bridge.py --forget   forget the saved address and key"""
import base64, hashlib, json, os, secrets, socket, struct, sys, threading, time, urllib.error, urllib.request
from getpass import getpass
from pathlib import Path

HOME = Path(os.environ.get("APPDATA") or Path.home() / ".config") / "SuluBot" / "bridge.json"
VERSION = "1.0.0"


class ObsError(Exception):
    pass


class Obs:
    """Just enough of obs-websocket 5 (built into OBS 28 and newer), over a plain socket to this computer."""

    def __init__(self, port: int, password: str):
        self.port, self.password, self.sock, self.lock = port, password, None, threading.Lock()

    def _recv(self, n: int) -> bytes:
        out = b""
        while len(out) < n:
            piece = self.sock.recv(n - len(out))
            if not piece:
                raise ObsError("OBS closed the connection.")
            out += piece
        return out

    def _read(self) -> dict:
        text = b""
        while True:
            a, b = self._recv(2)
            n = b & 127
            n = struct.unpack(">H", self._recv(2))[0] if n == 126 else struct.unpack(">Q", self._recv(8))[0] if n == 127 else n
            if n > 4_000_000:
                raise ObsError("OBS sent something far too big.")
            body, kind = self._recv(n), a & 15
            if kind == 8:
                code = struct.unpack(">H", body[:2])[0] if len(body) > 1 else 0
                raise ObsError("OBS says that password is wrong." if code == 4009 else f"OBS closed the connection ({code}).")
            if kind == 9:
                self._write(body, 10)
            elif kind in (0, 1):
                text += body
                if a & 128:
                    return json.loads(text)

    def _write(self, body: bytes, kind: int = 1):
        mask, n = secrets.token_bytes(4), len(body)
        head = bytes([128 | kind]) + (bytes([128 | n]) if n < 126 else bytes([254]) + struct.pack(">H", n) if n < 65536 else bytes([255]) + struct.pack(">Q", n))
        self.sock.sendall(head + mask + bytes(c ^ mask[i % 4] for i, c in enumerate(body)))

    def open(self):
        self.close()
        try:
            self.sock = socket.create_connection(("127.0.0.1", self.port), timeout=8)
        except OSError:
            raise ObsError("OBS isn't open, or its WebSocket server is off (Tools, WebSocket Server Settings).")
        self.sock.sendall((f"GET / HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                           f"Sec-WebSocket-Key: {base64.b64encode(secrets.token_bytes(16)).decode()}\r\nSec-WebSocket-Protocol: obswebsocket.json\r\n\r\n").encode())
        head = b""
        while not head.endswith(b"\r\n\r\n"):
            head += self._recv(1)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise ObsError("Something else is using OBS's port.")
        hello, me = self._read()["d"], {"rpcVersion": 1, "eventSubscriptions": 0}
        if hello.get("authentication"):
            b64 = lambda s: base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()
            me["authentication"] = b64(b64(self.password + hello["authentication"]["salt"]) + hello["authentication"]["challenge"])
        self._write(json.dumps({"op": 1, "d": me}).encode())
        if self._read().get("op") != 2:
            raise ObsError("OBS didn't let the bridge in.")

    def close(self):
        if self.sock:
            self.sock.close()
        self.sock = None

    def ask(self, what: str) -> dict:
        with self.lock:
            for first in (True, False):
                try:
                    if not self.sock:
                        self.open()
                    rid = secrets.token_hex(8)
                    self._write(json.dumps({"op": 6, "d": {"requestType": what, "requestId": rid}}).encode())
                    while True:
                        m = self._read()
                        if m.get("op") == 7 and m["d"].get("requestId") == rid:
                            s = m["d"]["requestStatus"]
                            if not s.get("result"):
                                raise ObsError({"SaveReplayBuffer": "The replay buffer is off. In OBS press Start Replay Buffer."}.get(what) or s.get("comment") or "OBS said no.")
                            return m["d"].get("responseData") or {}
                except (OSError, ValueError, KeyError) as e:
                    self.close()
                    if not first:
                        raise ObsError(f"OBS didn't answer ({type(e).__name__}).")
                except ObsError as e:
                    if "closed the connection" not in str(e) or not first:
                        raise
                    self.close()


def web(cfg, path, body=None, timeout=70):
    q = urllib.request.Request(cfg["site"] + path, data=None if body is None else json.dumps(body).encode(),
                               headers={"Authorization": "Bearer " + cfg["key"], "Content-Type": "application/json", "User-Agent": "SuluBot-Bridge/" + VERSION})
    return urllib.request.urlopen(q, timeout=timeout)


def report(cfg, req, good, note="", status=None):
    try:
        web(cfg, "/pub/sulubot/bridge/report", {"req": req, "ok": good, "note": note[:300], **({"status": status} if status else {})}, 15).close()
    except (OSError, urllib.error.URLError):
        print("  (couldn't tell the website)")


def do(cfg, obs, e, may_stream):
    what, req = e.get("do"), str(e.get("req") or "")
    try:
        if what == "saveReplay":
            obs.ask("SaveReplayBuffer")
            time.sleep(1.5)
            name = Path(str(obs.ask("GetLastReplayBufferReplay").get("savedReplayPath") or "")).name      # the name only: folders stay private
            print(f"  Replay saved: {name}")
            report(cfg, req, True, name)
        elif what in ("startStream", "stopStream"):
            if not may_stream:
                raise ObsError("This key may only save replays.")
            obs.ask("StartStream" if what == "startStream" else "StopStream")
            print("  Stream started." if what == "startStream" else "  Stream stopped.")
            report(cfg, req, True, what)
    except ObsError as x:
        print(f"  {x}")
        report(cfg, req, False, str(x))


def setup() -> dict:
    if "--forget" in sys.argv:
        HOME.unlink(missing_ok=True)
    try:
        return json.loads(HOME.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    print("\n  First time: three questions.\n")
    site = input("  Your SuluClip address (https://...): ").strip().rstrip("/")
    if not site.startswith(("https://", "http://127.0.0.1", "http://localhost")):
        sys.exit("  The address has to start with https://")
    key = input("  Bridge key (SuluBot, OBS overlays, Make a bridge key): ").strip()
    print("  In OBS: Tools, WebSocket Server Settings, Enable, Show Connect Info.")
    cfg = {"site": site, "key": key, "port": 4455, "password": getpass("  OBS password (nothing shows while you type or paste): ").strip()}
    HOME.parent.mkdir(parents=True, exist_ok=True)
    HOME.write_text(json.dumps(cfg), encoding="utf-8")
    try:
        HOME.chmod(0o600)
    except OSError:
        pass
    return cfg


def main():
    cfg = setup()
    obs, wait = Obs(int(cfg.get("port") or 4455), cfg.get("password") or ""), 2
    print("\n  OBS bridge is running. Keep this window open while you stream.\n")
    while True:
        try:
            with web(cfg, "/pub/sulubot/bridge/live") as r:
                may_stream = False
                for line in r:
                    if not line.startswith(b"data: "):
                        continue
                    e = json.loads(line[6:])
                    if e.get("type") == "hello":
                        wait, may_stream = 2, bool(e.get("stream"))
                        print("  Connected to SuluClip.")
                        try:
                            print("  OBS found. Replay buffer is " + ("on." if obs.ask("GetReplayBufferStatus").get("outputActive") else "off: press Start Replay Buffer in OBS."))
                        except ObsError as x:
                            print(f"  {x}")
                    if e.get("type") == "bridge":
                        do(cfg, obs, e, may_stream)
        except urllib.error.HTTPError as e:
            if e.code in (401, 404):
                sys.exit("  That key was switched off or isn't right. Run this again with --forget and make a new key.")
        except (OSError, ValueError):
            pass
        time.sleep(wait)
        wait = min(60, wait * 2)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n  Stopped.")
