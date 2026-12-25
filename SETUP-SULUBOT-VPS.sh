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
say "  3. restart SuluClip's app once (about 20 seconds) so it knows about SuluBot. Only when nothing is being made"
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
N="$(busy)"
if [ "$N" = 0 ]; then dc up -d app; say "SuluClip knows SuluBot now. Open it and look for SuluBot in the menu."
else say "SuluClip is working on something ($N), so it was NOT restarted. When it is finished, run:  docker compose up -d app"; fi
say "Backups: run  bash BACKUP.sh  or add it to cron. Undo everything: bash scripts/sulubot/remove.sh"
