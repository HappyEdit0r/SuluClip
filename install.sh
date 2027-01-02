#!/usr/bin/env bash
# Puts the SULULU PLAYER video worker on this server, in its own container beside SuluClip. Nothing of SuluClip is
# touched, no port is opened. Run it again to update. Remove it: bash install.sh remove
set -euo pipefail
DIR=${SULULU_DIR:-/opt/sululu-worker} NAME=sululu-worker SITE=${SULULU_SITE:-https://sululu-player.kanwarjotsahota01.chatgpt.site}
FROM=${SULULU_FROM:-https://raw.githubusercontent.com/HappyEdit0r/SuluClip/sululu-worker}
follow() { touch "$DIR/log"; tail -n +1 -f "$DIR/log" & t=$!; while ! flock -n "$DIR/lock" true; do sleep 1; done; sleep 1; kill "$t"; wait "$t" 2>/dev/null || true; }
no() { echo; echo "RESULT failed: $1"; exit 1; }
work() {
  echo "Building the worker. This takes a few minutes. You can close Termius: it goes on by itself."
  docker build -q -t "$NAME" "$DIR/app" >/dev/null || no "the worker could not be built."
  docker stop -t 20 "$NAME" >/dev/null 2>&1 || true; docker rm -f "$NAME" >/dev/null 2>&1 || true
  find "$DIR/work" -mindepth 1 -delete                      # leftovers of a job that was cut off
  cpus=$(nproc); [ "$cpus" -le 4 ] || cpus=4                 # at most 4, and a low share, so SuluClip's own clips go first
  docker run -d --name "$NAME" --restart unless-stopped --init --env-file "$DIR/key.env" -e PROCESSOR_TEMP=/work -v "$DIR/work:/work" \
    --cpus "$cpus" --cpu-shares 256 --memory 4g --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=5m --log-opt max-file=2 "$NAME" >/dev/null || no "the worker could not start."
  sleep 15
  log=$(docker logs --tail 20 "$NAME" 2>&1)
  if grep -q "API 401" <<<"$log"; then rm -f "$DIR/key.env"; docker rm -f "$NAME" >/dev/null; no "the website refused the key. Download a new config in SULULU PLAYER Settings and run this again."; fi
  if [ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$NAME")" != "true 0" ] || ! grep -q "FFmpeg and FFprobe are available" <<<"$log" || grep -qE "API [0-9]|fetch failed" <<<"$log"; then echo "$log"; no "the worker has a problem. Send a picture of this."; fi
  echo; echo "RESULT ok: the SULULU worker is running."
}
# Goes on in the background, so a phone that closes the connection doesn't stop it. Running the line again shows it.
main() {
  if [ "${1:-}" = work ]; then exec 9>"$DIR/lock"; flock -n 9 || exit 0; work; exit 0; fi
  [ "$(id -u)" = 0 ] || no "sign in as root first."
  command -v docker >/dev/null || no "Docker is not on this server."
  if [ "${1:-}" = remove ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; docker rmi "$NAME" >/dev/null 2>&1 || true; rm -rf "$DIR"; echo "RESULT ok: the worker is removed."; exit 0; fi
  mkdir -p "$DIR/work" "$DIR/app"; chmod 700 "$DIR"; chown 1000:1000 "$DIR/work"
  if [ -e "$DIR/lock" ] && ! flock -n "$DIR/lock" true; then echo "It is still being installed. Here is how far it is:"; follow; exit 0; fi
  free=$(df -Pk "$DIR" | awk 'NR==2{print int($4/1048576)}'); echo "Free space: $free GB"
  [ "$free" -ge 15 ] || no "less than 15 GB is free."
  curl -fsSL "$FROM/worker.mjs" -o "$DIR/app/worker.mjs"; curl -fsSL "$FROM/Dockerfile" -o "$DIR/app/Dockerfile"
  curl -fsSL "$FROM/install.sh" -o "$DIR/install.sh"
  if [ ! -s "$DIR/key.env" ]; then
    echo; echo "Paste everything from your SULULU-Worker-Config file, then press Enter. It stays hidden:"
    read -rs text < "${SULULU_TTY:-/dev/tty}" || true; echo
    key=$(grep -oE 'pc\.[A-Za-z0-9_-]{1,128}\.[0-9a-f]{64}' <<<"$text" | head -1) || no "that is not the worker config. Run this again."
    (umask 077; printf 'SULULU_BASE_URL=%s\nPROCESSOR_API_SECRET=%s\n' "$SITE" "$key" > "$DIR/key.env")
  fi
  : > "$DIR/log"; touch "$DIR/lock"
  setsid nohup bash "$DIR/install.sh" work >> "$DIR/log" 2>&1 < /dev/null &
  sleep 1; follow
}
main "$@"
