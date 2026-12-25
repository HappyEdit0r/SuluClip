#!/usr/bin/env bash
# Builds SuluBot from the code that is here now, and goes back by itself when the new one doesn't start.
. "$(dirname "$0")/scripts/sulubot/common.sh"
backup_bot || die "The backup did not work, so nothing was changed."
docker tag sulubot:latest sulubot:previous
dc build -q sulubot-api; dc up -d $BOT
if healthy; then say "Updated."; exit 0; fi
say "The new version did not start. Going back."; docker tag sulubot:previous sulubot:latest; dc up -d --no-build $BOT
healthy && die "The old version runs again." || die "SuluBot doesn't answer. Look at: docker compose logs sulubot-api"
