#!/usr/bin/env bash
# Signs SULUBOT with the App Store Connect key and sends it to TestFlight. Only GitHub runs this (.github/workflows/ios.yml).
#     bash ios/ci/upload.sh ready                       before building: are the key and the app there?
#     bash ios/ci/upload.sh send <archive> 1.0.0 12.1   sign, upload, and wait until Apple has checked the build
# The key only ever exists in a private folder that is deleted at the end, also when something fails. Xcode's own log can
# name the account's owner, and this repository's logs are public: only its errors are shown, with names taken out.
set -euo pipefail
umask 077

for name in ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8 APPLE_TEAM_ID; do
  if [ -z "${!name:-}" ]; then
    echo "::error::The secret $name is missing. Add it on GitHub: Settings, Secrets and variables, Actions."
    exit 1
  fi
done

work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/sulubot.XXXXXX")"
trap 'rm -rf "$work"' EXIT
export KEY_FILE="$work/key.p8"
# also right when the key was copied without its first and last line, or as one long line
{
  echo "-----BEGIN PRIVATE KEY-----"
  printf '%s' "$ASC_KEY_P8" | sed -e 's/-----[A-Z ]*-----//g' | tr -d ' \t\r\n' | fold -w 64
  printf '\n-----END PRIVATE KEY-----\n'
} > "$KEY_FILE"
unset ASC_KEY_P8
if ! openssl pkey -in "$KEY_FILE" -noout > /dev/null 2>&1; then
  echo "::error::ASC_KEY_P8 is not a whole key. Paste everything that is in the .p8 file."
  exit 1
fi

here="$(cd "$(dirname "$0")" && pwd)"
case "${1:-}" in
  ready)
    python3 "$here/testflight.py" ready
    ;;
  send)
    archive="$2" version="$3" build="$4"
    cat > "$work/options.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>uploadSymbols</key><true/>
</dict></plist>
PLIST
    echo "Signing and uploading SULUBOT $version ($build). This takes a few minutes."
    if ! xcodebuild -exportArchive -archivePath "$archive" -exportPath "$work/export" -exportOptionsPlist "$work/options.plist" \
        -allowProvisioningUpdates -authenticationKeyPath "$KEY_FILE" -authenticationKeyID "$ASC_KEY_ID" \
        -authenticationKeyIssuerID "$ASC_ISSUER_ID" > "$work/log.txt" 2>&1; then
      echo "::error::Signing or uploading failed. Nothing is on TestFlight."
      { grep -E 'error:|NSLocalizedRecoverySuggestion' "$work/log.txt" || true; } | sort -u | head -20 \
        | sed -E -e 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/(email)/g' -e 's/([Tt]eam) "[^"]*"/\1 (name)/g' \
                 -e 's/(Distribution|Development|Developer): [^"(]*/\1: (name) /g' -e 's/[0-9a-f]{8}-[0-9a-f-]{27}/(id)/g'
      if grep -q 'Cloud signing permission' "$work/log.txt"; then
        echo "The key needs the Admin role. Make a new Team Key with Admin in App Store Connect and change the three ASC_ secrets."
      fi
      exit 1
    fi
    echo "The upload worked. Apple is checking the build now."
    python3 "$here/testflight.py" wait "$version" "$build"
    ;;
  *)
    echo "Use: upload.sh ready | upload.sh send <archive> <version> <build>"
    exit 2
    ;;
esac
