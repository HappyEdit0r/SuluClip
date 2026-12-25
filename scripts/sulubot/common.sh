# shellcheck shell=bash disable=SC2034
# Shared by the SuluBot server scripts. Not run by itself.
set -euo pipefail
export LC_ALL=C.UTF-8
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; cd "$ROOT"
BACKUPS="${SULUBOT_BACKUPS:-/srv/suluclip/backups/sulubot}"
say() { echo "  $*"; }
die() { echo; echo "  STOPPED: $*"; exit 1; }
ask() { local a; [ "${SULUBOT_YES:-}" = 1 ] && return 0; read -r -p "  $* (yes/no) " a; [ "$a" = yes ]; }
val() { sed -n "s/^$1=//p" .env | tail -1; }
[ -f .env ] || die "There is no .env here. Install SuluClip first."
command -v docker >/dev/null && docker compose version >/dev/null 2>&1 || die "Docker isn't here."
dc() { docker compose "$@"; }
BOT="sulubot-db sulubot-redis sulubot-api sulubot-bot sulubot-jobs"
healthy() { for _ in $(seq 60); do dc exec -T sulubot-api node -e "fetch('http://127.0.0.1:8788/healthz').then(r=>r.json()).then(d=>process.exit(d.ok&&d.bot&&d.jobs?0:1),()=>process.exit(1))" 2>/dev/null && return 0; sleep 3; done; return 1; }
busy() { dc exec -T app python -c 'import json,urllib.request;d=json.load(urllib.request.urlopen("http://127.0.0.1:8787/healthz",timeout=8));print(d["live"]+d["videos"]+d["clips_waiting"])' 2>/dev/null || echo unknown; }
app_ok() { local n=0; for _ in $(seq 40); do if dc exec -T app python -c 'import urllib.request;urllib.request.urlopen("http://127.0.0.1:8787/healthz",timeout=5)' 2>/dev/null; then n=$((n+1)); [ "$n" -ge 2 ] && return 0; else n=0; fi; sleep 4; done; return 1; }
backup_bot() {
  mkdir -p "$BACKUPS"; chmod 700 "$BACKUPS"; local f; f="$BACKUPS/sulubot-$(date +%Y%m%d-%H%M%S)${1:+-$1}.dump"
  dc exec -T sulubot-db pg_dump -U sulubot -Fc sulubot > "$f.part" && [ -s "$f.part" ] || { rm -f "$f.part"; return 1; }
  mv "$f.part" "$f"; chmod 600 "$f"; [ -n "${1:-}" ] || ls -1t "$BACKUPS"/sulubot-*.dump | tail -n +15 | xargs -r rm -f      # keeps 14; never tidies up during a restore
  say "Backup: $f"
}
