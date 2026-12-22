#!/usr/bin/env bash
# Starts SuluClip in a Codespace (or any dev container). In a Codespace it is told the private address it is opened at.
if [ -n "$CODESPACE_NAME" ]; then
  export SULUCLIP_PUBLIC_URL="https://${CODESPACE_NAME}-8787.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi
exec python -m studio.server
