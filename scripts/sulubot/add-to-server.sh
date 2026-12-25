#!/usr/bin/env bash
# Puts SuluBot on this server, beside SuluClip. Accounts, videos, clips and settings stay. Safe to run again.
set -uo pipefail
export LC_ALL=C.UTF-8
APP=/opt/suluclip/app
BRANCH=feature/sulubot-integration
asapp() { runuser -u suluclip -- env HOME=/opt/suluclip "$@"; }
stop() { echo; echo "  STOPPED: $*"; echo "RESULT failed"; exit 1; }
cd "$APP" || stop "SuluClip is not on this server."
echo; echo "  ADD SULUBOT TO SULUCLIP"; echo
N=$(docker compose exec -T app python -c 'import json,urllib.request;d=json.load(urllib.request.urlopen("http://127.0.0.1:8787/healthz",timeout=8));print(d["live"]+d["videos"]+d["clips_waiting"])' 2>/dev/null) || stop "SuluClip does not answer. Start it first (SULUCLIP-RESTART.bat)."
[ "$N" = 0 ] || stop "SuluClip is working on $N video(s), clip(s) or recording(s). Wait until it is finished, then run this again."
[ -z "$(asapp git status --porcelain --untracked-files=no)" ] || stop "The code on the server was changed by hand. Nothing was changed."
OLD=$(asapp git rev-parse HEAD); WAS=$(asapp git rev-parse --abbrev-ref HEAD)
echo "  1/3 Backup"
suluclip backup || stop "The backup did not work, so nothing was changed."
echo "  2/3 Getting the code from GitHub"
asapp git fetch -q origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" || stop "GitHub can't be reached. Nothing was changed."
asapp git merge-base --is-ancestor "$OLD" "origin/$BRANCH" || stop "The server has newer code than SuluBot was made for. Tell Claude. Nothing was changed."
if [ "$WAS" = "$BRANCH" ]; then asapp git merge -q --ff-only "origin/$BRANCH"; else asapp git checkout -q -B "$BRANCH" --track "origin/$BRANCH"; fi || stop "The code could not be switched."
# ten people may have an account (it was two); a number someone picked by hand stays
CMD=/usr/local/sbin/suluclip; [ ! -f "$CMD" ] || sed -i -e 's/^MOST=2\b.*/MOST=10                     # the owner and nine more people/' -e 's/"Both accounts are made already\."/"All accounts are made already."/' "$CMD"
echo "  3/3 Setup"
bash SETUP-SULUBOT-VPS.sh; R=$?
if [ "$R" = 0 ]; then echo; echo "RESULT ok"; exit 0; fi
if [ "$R" = 3 ]; then echo "RESULT waiting"; exit 0; fi
# not installed: the code goes back too, unless SuluBot was already running here before
if [ "$WAS" != "$BRANCH" ] && ! docker compose exec -T app test -f studio/sulubot.py 2>/dev/null; then
  docker compose stop sulubot-api sulubot-bot sulubot-jobs sulubot-db sulubot-redis >/dev/null 2>&1
  sed -i '/^COMPOSE_FILE=/s|:docker-compose.sulubot.yml||' .env
  asapp git checkout -q "$WAS" && echo "  The code is back to the version you had."
fi
echo "RESULT failed"; exit 1
