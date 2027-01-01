"""Looks at a finished SULUBOT.app before it goes anywhere:  python3 ios/ci/check_app.py <SULUBOT.app> [version build]"""
import plistlib
import struct
import sys
from pathlib import Path

app = Path(sys.argv[1])
info = plistlib.loads((app / "Info.plist").read_bytes())
icon = (Path(__file__).parent.parent / "SULUBOT/Assets.xcassets/AppIcon.appiconset/AppIcon.png").read_bytes()
wide, high, _, colors = struct.unpack(">IIBB", icon[16:26])
binary = b"".join(f.read_bytes() for f in app.iterdir() if f.is_file() and (f.name == "SULUBOT" or f.suffix == ".dylib"))
bad = 0


def check(what, ok, got=""):
    global bad
    bad += not ok
    print(("ok    " if ok else "WRONG ") + what + (f": {got}" if got != "" else ""))


check("bundle ID", info["CFBundleIdentifier"] == "com.hxppy.sulubot", info["CFBundleIdentifier"])
check("name on the Home Screen", info["CFBundleDisplayName"] == "SULUBOT")
check("iPhone only", info["UIDeviceFamily"] == [1], info["UIDeviceFamily"])
check("made with Xcode 26 or newer", int(info["DTXcode"]) >= 2600, f"Xcode {info['DTXcode']}, {info['DTSDKName']}")
check("works from iOS", info["MinimumOSVersion"] == "17.0", info["MinimumOSVersion"])
check("only ordinary HTTPS (no export papers)", info["ITSAppUsesNonExemptEncryption"] is False)
check("HTTPS has no exceptions", "NSAppTransportSecurity" not in info)
asks = sorted(k for k in info if k.endswith("UsageDescription"))
check("asks only for what is needed", asks == ["NSCameraUsageDescription", "NSMicrophoneUsageDescription", "NSPhotoLibraryAddUsageDescription"], ", ".join(asks))
check("icon is 1024 x 1024 without transparency", (wide, high, colors) == (1024, 1024, 2) and b"tRNS" not in icon, f"{wide} x {high}")
check("icon is in the app", bool(info.get("CFBundleIcons")))
check("the website's address is in it", b"zap.cloud/app/sulubot" in binary)
check("nothing for the tests is in it", b"SULUBOT_TEST" not in binary)
if len(sys.argv) > 3:
    check("version", info["CFBundleShortVersionString"] == sys.argv[2], info["CFBundleShortVersionString"])
    check("build number", info["CFBundleVersion"] == sys.argv[3], info["CFBundleVersion"])
sys.exit(f"{bad} thing(s) wrong" if bad else 0)
