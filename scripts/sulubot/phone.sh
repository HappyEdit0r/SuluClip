#!/usr/bin/env bash
# Adds SuluBot from a phone: the work runs on the server by itself, so it goes on when the phone locks or loses the
# connection. Running this again shows how far it is. Everything it does is in add-to-server.sh.
main() {
  local log=/root/sulubot-install.log b=feature/sulubot-integration n=0 now
  [ "$(id -u)" = 0 ] || { echo "Sign in as root first."; exit 1; }
  [ -d /opt/suluclip/app ] || { echo "SuluClip is not on this server."; exit 1; }
  if systemctl is-active -q sulubot-install; then
    echo "It is already working. This is how far it is:"
  else
    runuser -u suluclip -- env HOME=/opt/suluclip git -C /opt/suluclip/app fetch -q origin "+refs/heads/$b:refs/remotes/origin/$b" </dev/null || { echo "GitHub can't be reached."; exit 1; }
    runuser -u suluclip -- env HOME=/opt/suluclip git -C /opt/suluclip/app show "origin/$b:scripts/sulubot/add-to-server.sh" </dev/null > /root/add-sulubot.sh || exit 1
    : > "$log"; chmod 600 "$log"
    systemd-run -q --collect --unit=sulubot-install --setenv=HOME=/root --setenv=SULUBOT_YES=1 bash -c "bash /root/add-sulubot.sh </dev/null >> $log 2>&1; rm -f /root/add-sulubot.sh" </dev/null || { echo "It could not be started."; exit 1; }
    echo "Started. It takes about 10 minutes, longer when SuluClip is busy. You can lock your phone; paste the same line again to look."
  fi
  while :; do
    now=$(wc -l < "$log"); [ "$now" -gt "$n" ] && { sed -n "$((n + 1)),${now}p" "$log"; n=$now; }
    grep -q '^RESULT' "$log" && break
    systemctl is-active -q sulubot-install || { sleep 2; grep -q '^RESULT' "$log" || echo "RESULT stopped early" >> "$log"; break; }
    sleep 3
  done
  sed -n "$((n + 1)),\$p" "$log"
}
main
