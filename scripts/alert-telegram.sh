#!/usr/bin/env bash
# Sends one alert to a Telegram chat through a bot you made with @BotFather. Use as ALERT_CMD in /etc/jobhot/monitor.env (DEP-10, docs/monitoring.md):
#   ALERT_CMD="/opt/jobhot/scripts/alert-telegram.sh"     TELEGRAM_BOT_TOKEN=<from BotFather>     TELEGRAM_CHAT_ID=<your chat id>
# The token is part of the URL Telegram wants, so the URL is handed to curl on stdin, not on the command line (the process list is world-readable); the text goes through a
# private temporary file for the same reason and so that quotes and newlines in it are encoded properly.
set -euo pipefail
msg="${*: -1}"
[[ $# -ge 1 && -n "$msg" ]] || { echo "usage: alert-telegram.sh <message>" >&2; exit 2; }
[[ -n "${TELEGRAM_BOT_TOKEN:-}" && -n "${TELEGRAM_CHAT_ID:-}" ]] || { echo "alert-telegram: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID" >&2; exit 2; }
[[ "$TELEGRAM_BOT_TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]+$ ]] || { echo "alert-telegram: TELEGRAM_BOT_TOKEN does not look like a bot token (123456:ABC...)" >&2; exit 2; }
tmp="$(umask 077; mktemp)"; trap 'rm -f "$tmp"' EXIT
printf '%s' "$msg" >"$tmp"
printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TELEGRAM_BOT_TOKEN" |
  curl -fsS -m 15 --retry 2 -o /dev/null -K - --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" --data-urlencode "text@${tmp}"
