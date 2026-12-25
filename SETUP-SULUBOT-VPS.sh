#!/usr/bin/env bash
# Adds SuluBot next to a SuluClip that already runs on this server. Asks before it changes anything. Safe to run again.
. "$(dirname "$0")/scripts/sulubot/common.sh"
echo; echo "  SULUBOT SETUP"; echo
MEM=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); DISK=$(df -Pm . | awk 'NR==2{print $4}')
say "Free memory: ${MEM} MB. Free disk: ${DISK} MB. Processors: $(nproc)."
[ "$MEM" -ge 2500 ] || die "SuluBot wants 2500 MB of free memory, so that making videos isn't slowed down."
[ "$DISK" -ge 5000 ] || die "SuluBot wants 5 GB of free disk space."
dc ps --status running --services | grep -qx app || die "SuluClip isn't running here."
echo
say "This will:"
say "  1. copy .env to a backup, and add SuluBot's own keys to it (nothing in it is changed)"
say "  2. build SuluBot and start five small containers. No port is opened, Nginx is not touched"
say "  3. build SuluClip with the SuluBot section and restart it once (about 20 seconds), only when nothing is being made"
say "     If it does not start, the version you have now comes back by itself"
echo; ask "Go on?" || die "Nothing was changed."
cp -p .env ".env.before-sulubot-$(date +%Y%m%d-%H%M%S)"
add() { grep -q "^$1=." .env || { [ -z "$(tail -c1 .env)" ] || echo >> .env; echo "$1=$2" >> .env; }; }
rnd() { openssl rand -hex 32; }
add SULUBOT_SECRET "$(rnd)"; add SULUBOT_KEY "$(rnd)"; add SULUBOT_DB_PASSWORD "$(rnd)"; chmod 600 .env
FILES="$(val COMPOSE_FILE)"; FILES="${FILES:-docker-compose.yml}"
case ":$FILES:" in *:docker-compose.sulubot.yml:*) ;; *) if grep -q '^COMPOSE_FILE=' .env; then sed -i "s|^COMPOSE_FILE=.*|COMPOSE_FILE=$FILES:docker-compose.sulubot.yml|" .env; else add COMPOSE_FILE "$FILES:docker-compose.sulubot.yml"; fi ;; esac
dc config -q || die "The settings don't fit together. Your old .env is kept beside it."
say "Building (a few minutes)..."; dc build -q sulubot-api
dc up -d --no-deps sulubot-db sulubot-redis; dc up -d $BOT
healthy || { dc logs --tail 30 $BOT; die "SuluBot didn't start. SuluClip was not touched. Undo: bash scripts/sulubot/remove.sh"; }
say "SuluBot is running."
add SULUBOT_URL "http://sulubot-api:8788"
say "Building SuluClip with the SuluBot section (a few minutes)..."
dc exec -T app test -f studio/sulubot.py 2>/dev/null || docker tag "$(docker inspect -f '{{.Image}}' "$(dc ps -q app)")" suluclip-app:before-sulubot
dc build -q app
N="$(busy)"
[ "$N" = 0 ] || { say "SuluBot runs, but SuluClip is working on something ($N), so it was NOT restarted."; say "When it is finished, run this again. That is quick."; exit 3; }
dc up -d app
if ! app_ok; then
  dc logs --tail 30 app
  say "SuluClip did not start with SuluBot. Going back to how it was."
  if docker image inspect suluclip-app:before-sulubot >/dev/null 2>&1; then docker tag suluclip-app:before-sulubot suluclip-app:latest; fi
  sed -i 's|^SULUBOT_URL=.*|# SULUBOT_URL=|' .env
  dc up -d --no-build --force-recreate app
  if app_ok; then die "SuluClip runs again as before. Its last messages are above."; else die "SuluClip does not answer. Look at: docker compose logs app"; fi
fi
dc exec -T app python -c 'import os,urllib.request;urllib.request.urlopen(os.environ["SULUBOT_URL"]+"/healthz",timeout=8)' || die "SuluClip runs, but it can't reach SuluBot. Look at: docker compose logs sulubot-api"
say "Ready. Open SuluClip and look for SuluBot in the menu."
say "Backups: run  bash BACKUP.sh  or add it to cron. Undo everything: bash scripts/sulubot/remove.sh"
