#!/usr/bin/env bash
# Sends one alert as a push notification through ntfy (https://ntfy.sh, or your own server). Use as ALERT_CMD in /etc/jobhot/monitor.env (DEP-10, docs/monitoring.md):
#   ALERT_CMD="/opt/jobhot/scripts/alert-ntfy.sh"       NTFY_URL=https://ntfy.sh/<a-long-random-topic-name>      NTFY_TOKEN=<only for a server that needs a login>
# On ntfy.sh a topic has no password: anyone who knows its name can read it and write to it, so make the name long and random (openssl rand -hex 12) and treat it as a secret.
# The message is sent as the request body, the token as a header read from stdin: neither shows up in the process list.
set -euo pipefail
msg="${*: -1}"
[[ $# -ge 1 && -n "$msg" ]] || { echo "usage: alert-ntfy.sh <message>" >&2; exit 2; }
[[ "${NTFY_URL:-}" == https://* ]] || { echo "alert-ntfy: NTFY_URL must be an https:// address (the topic)" >&2; exit 2; }
{
  echo 'header = "Title: JobHot"'
  echo 'header = "Priority: high"'
  [[ -z "${NTFY_TOKEN:-}" ]] || echo "header = \"Authorization: Bearer ${NTFY_TOKEN}\""
  echo "url = \"${NTFY_URL}\""
} | curl -fsS -m 15 --retry 2 -o /dev/null -K - --data-binary "$msg"
