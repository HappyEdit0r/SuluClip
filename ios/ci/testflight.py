"""Asks App Store Connect two things. It only reads, and prints no names, no keys and none of Apple's answers as they are,
because this repository's logs are public.
    python3 ios/ci/testflight.py ready              is there an app to upload to?
    python3 ios/ci/testflight.py wait 1.0.0 12.1    has Apple finished checking this build?
Needs ASC_KEY_ID, ASC_ISSUER_ID and KEY_FILE (where the .p8 key is)."""
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BUNDLE = "com.hxppy.sulubot"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def raw(der: bytes) -> bytes:
    """openssl's signature, as the plain 64 bytes a web token wants."""
    def number(at):
        size = der[at + 1]
        return int.from_bytes(der[at + 2:at + 2 + size], "big").to_bytes(32, "big"), at + 2 + size
    r, at = number(2)
    return r + number(at)[0]


def token() -> str:
    now = int(time.time())
    parts = [{"alg": "ES256", "kid": os.environ["ASC_KEY_ID"], "typ": "JWT"},
             {"iss": os.environ["ASC_ISSUER_ID"], "iat": now - 30, "exp": now + 600, "aud": "appstoreconnect-v1"}]
    text = ".".join(b64(json.dumps(p).encode()) for p in parts)
    der = subprocess.run(["openssl", "dgst", "-sha256", "-sign", os.environ["KEY_FILE"]], input=text.encode(), capture_output=True)
    if der.returncode:
        sys.exit("ASC_KEY_P8 can't be used as a key. Copy the whole .p8 file into the secret, with its first and last line.")
    return text + "." + b64(raw(der.stdout))


def ask(path: str, **query) -> list:
    url = f"https://api.appstoreconnect.apple.com/v1/{path}?" + urllib.parse.urlencode(query)
    for tries in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": "Bearer " + token()}), timeout=30) as r:
                return json.load(r)["data"]
        except urllib.error.HTTPError as e:
            if e.code == 401:
                sys.exit("Apple doesn't accept the key. Check ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8.")
            if e.code == 403:
                sys.exit("The key may not do this. It has to be a Team Key with the Admin role, and new Apple agreements must be accepted.")
            if e.code < 500 and e.code != 429:
                sys.exit(f"Apple answered with error {e.code}.")
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(10 * (tries + 1))
    sys.exit("App Store Connect doesn't answer. Try again later.")


def app_id() -> str:
    apps = [a for a in ask("apps", **{"filter[bundleId]": BUNDLE}) if a["attributes"]["bundleId"] == BUNDLE]
    if not apps:
        sys.exit(f"There is no app with the bundle ID {BUNDLE} in App Store Connect yet. Make it there first: Apps, +, New App.")
    return apps[0]["id"]


def ready():
    app_id()
    print("The app is there in App Store Connect.")


def wait(version: str, build: str):
    app, end = app_id(), time.time() + 40 * 60
    while time.time() < end:
        found = ask("builds", **{"filter[app]": app, "filter[version]": build, "filter[preReleaseVersion.version]": version})
        state = found[0]["attributes"]["processingState"] if found else "NOT LISTED YET"
        print(time.strftime("%H:%M:%S"), state, flush=True)
        if state == "VALID":
            groups = ask("betaGroups", **{"filter[app]": app, "filter[isInternalGroup]": "true"})
            print(f"SULUBOT {version} ({build}) is on TestFlight. " + ("An internal group is there." if groups else
                  "There is no internal testing group yet: make one in App Store Connect, TestFlight, and add yourself."))
            return
        if state in ("INVALID", "FAILED"):
            sys.exit("Apple refused this build. The reason is in the email Apple sent to the account's owner.")
        time.sleep(45)
    sys.exit("The upload worked, but Apple is still checking the build after 40 minutes. Look in App Store Connect, TestFlight.")


if __name__ == "__main__":
    ready() if sys.argv[1:] == ["ready"] else wait(*sys.argv[2:4])
