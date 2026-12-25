#!/usr/bin/env bash
# Puts a SuluBot backup back:  bash RESTORE.sh /srv/suluclip/backups/sulubot/sulubot-....dump
. "$(dirname "$0")/scripts/sulubot/common.sh"
F="${1:-}"; [ -s "$F" ] || { ls -1t "$BACKUPS" 2>/dev/null | head; die "Say which backup file."; }
dc exec -T sulubot-db pg_restore -l < "$F" >/dev/null || die "That file can't be read as a backup."
say "This replaces what SuluBot has now with: $F"; ask "Go on?" || die "Nothing was changed."
backup_bot before-restore || die "Couldn't save what is there now, so nothing was changed."
dc stop sulubot-api sulubot-bot sulubot-jobs
dc exec -T sulubot-db pg_restore -U sulubot -d sulubot --clean --if-exists --single-transaction < "$F" || { dc up -d $BOT; die "It did not work. Everything is as it was."; }
dc up -d $BOT; healthy || die "SuluBot doesn't answer. Look at: docker compose logs sulubot-api"
say "Restored."
