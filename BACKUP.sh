#!/usr/bin/env bash
# A backup of SuluBot's database (commands, points, settings, locked keys). SuluClip has its own backup.
. "$(dirname "$0")/scripts/sulubot/common.sh"
backup_bot || die "The backup did not work."
say "To use it on another server you also need SULUBOT_KEY from .env. Keep that somewhere safe, apart from the backup."
