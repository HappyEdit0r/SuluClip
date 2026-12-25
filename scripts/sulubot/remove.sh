#!/usr/bin/env bash
# Switches SuluBot off and takes it out of SuluClip's settings. Its data stays, unless you say otherwise.
. "$(dirname "$0")/common.sh"
ask "Switch SuluBot off?" || die "Nothing was changed."
[ -n "$(dc ps -q sulubot-db 2>/dev/null)" ] && { backup_bot || say "(no backup was made)"; }
dc rm -sf $BOT
sed -i -e 's|^SULUBOT_URL=.*|# SULUBOT_URL=|' -e '/^COMPOSE_FILE=/s|:docker-compose.sulubot.yml||' .env
N="$(busy)"; if [ "$N" = 0 ]; then dc up -d app; else say "SuluClip is busy. When it is finished, run:  docker compose up -d app"; fi
say "SuluBot is off. Its data is still here (Docker volumes ending in sulubot_db and sulubot_redis)."
