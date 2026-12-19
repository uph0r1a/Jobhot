#!/usr/bin/env bash
# The CI side of the deploy (DEP-08): runs on the GitHub runner, opens one SSH connection to the server with the deploy key and sends one request, which deploy/ci-entry.sh on the
# server checks and runs. Usage:   deploy/ci-ssh.sh deploy|rollback|releases staging|production [<sha or tag>]
# Settings come from the environment's secrets (GitHub Environments, never from the repository): DEPLOY_HOST, DEPLOY_USER, DEPLOY_SSH_KEY (a private key that can only run ci-entry.sh),
# DEPLOY_KNOWN_HOSTS (the server's host key line(s), `ssh-keyscan -t ed25519 <host>` checked by you), and optionally DEPLOY_PORT.
# The host key is checked against DEPLOY_KNOWN_HOSTS and never accepted on first sight; the key file exists only for the duration of the call (mode 600, in a private temp directory).
set -euo pipefail
action="${1:-}"; target="${2:-}"; tag="${3:-}"
die() { echo "ci-ssh: $*" >&2; exit 1; }
case "$action" in deploy | rollback | releases) ;; *) die "usage: ci-ssh.sh deploy|rollback|releases staging|production [tag]" ;; esac
case "$target" in staging | production) ;; *) die "the environment must be staging or production" ;; esac
for v in DEPLOY_HOST DEPLOY_USER DEPLOY_SSH_KEY DEPLOY_KNOWN_HOSTS; do [[ -n "${!v:-}" ]] || die "$v is not set: add it to the '$target' environment's secrets (docs/runbook-cicd.md)"; done
[[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.:-]*$ ]] || die "DEPLOY_HOST does not look like a host name or address"
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "DEPLOY_USER does not look like a user name"
port="${DEPLOY_PORT:-22}"; [[ "$port" =~ ^[0-9]{1,5}$ ]] || die "DEPLOY_PORT must be a number"
[[ -z "$tag" || "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die "'$tag' is not a valid tag"

umask 077
dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" >"$dir/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" >"$dir/known_hosts"
chmod 600 "$dir/key" "$dir/known_hosts"
echo "ci-ssh: $action $target${tag:+ $tag} on ${DEPLOY_HOST}"
ssh -i "$dir/key" -p "$port" \
  -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$dir/known_hosts" \
  -o ServerAliveInterval=30 -o ServerAliveCountMax=20 -o ConnectTimeout=20 \
  -- "$DEPLOY_USER@$DEPLOY_HOST" "$action $target${tag:+ $tag}"
