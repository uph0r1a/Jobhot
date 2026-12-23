#!/usr/bin/env bash
# The ONLY thing the CI deploy key can do on the server (DEP-08). Install it as a forced command in the deploy user's ~/.ssh/authorized_keys (docs/runbook-cicd.md, step 3):
#
#   restrict,command="/opt/jobhot/deploy/ci-entry.sh" ssh-ed25519 AAAA... github-actions-deploy
#
# `restrict` switches off the terminal, forwarding and the agent; `command=` makes every login run this script, whatever the client asked for. The client's request arrives in
# $SSH_ORIGINAL_COMMAND and must be exactly one of:
#
#   deploy   staging|production <40-hex commit sha>     check the commit out (it must be on origin/main) and run deploy/ops.sh deploy with that image tag
#   rollback staging|production [<tag>]                 deploy/ops.sh rollback: the release before the current one, or the tag given
#   releases staging|production                         print the last lines of the release history (read only)
#
# Nothing else is accepted, no shell is ever started with the client's text, the text may hold only letters, digits, space, dot, dash and underscore, and only one deploy runs at a time.
# The registry login (docker login ghcr.io with a read-only token) and the git read access (a deploy key) are the deploy user's own, set up once by hand (runbook step 2).
set -euo pipefail
umask 027
REPO="${JOBHOT_DIR:-/opt/jobhot}"
refuse() { echo "ci-entry: refused: $*" >&2; exit 126; }

cmd="${SSH_ORIGINAL_COMMAND:-}"
[[ -n "$cmd" ]] || refuse "no command (this key can only run: deploy | rollback | releases)"
[[ "$cmd" =~ ^[A-Za-z0-9\ ._-]+$ ]] || refuse "the request holds characters that are not allowed"
read -r action target tag extra <<<"$cmd"
[[ -z "${extra:-}" ]] || refuse "too many words"

case "$target" in
  staging) env_name=staging; confirm="" ;;
  production | prod) env_name=prod; confirm="prod" ;;
  *) refuse "the environment must be staging or production" ;;
esac
tag_re='^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$'

[[ -d "$REPO/deploy" ]] || refuse "$REPO is not the project checkout (JOBHOT_DIR)"
cd "$REPO"
mkdir -p deploy/.state
exec 9>"${CI_ENTRY_LOCK:-deploy/.state/ci-deploy.lock}"
flock -n 9 || refuse "another deploy or rollback is running: try again when it has finished"

case "$action" in
  deploy)
    [[ "${tag:-}" =~ ^[0-9a-f]{40}$ ]] || refuse "deploy needs the full 40-character commit sha"
    git fetch --quiet --prune origin main || refuse "git fetch failed (the deploy key can no longer read the repository?)"
    git merge-base --is-ancestor "$tag" origin/main || refuse "commit $tag is not on origin/main: only merged commits are deployed"
    git checkout --quiet --detach "$tag" || refuse "cannot check $tag out (local changes in tracked files?)"
    echo "ci-entry: deploying $tag to $env_name"
    ENV="$env_name" TAG="$tag" CONFIRM="$confirm" bash deploy/ops.sh deploy
    ;;
  rollback)
    if [[ -n "${tag:-}" ]]; then [[ "$tag" =~ $tag_re ]] || refuse "'$tag' is not a valid image tag"; fi
    echo "ci-entry: rolling $env_name back${tag:+ to $tag}"
    ENV="$env_name" TAG="${tag:-}" CONFIRM="$confirm" bash deploy/ops.sh rollback
    ;;
  releases)
    [[ -z "${tag:-}" ]] || refuse "releases takes only the environment"
    f="deploy/.state/${env_name}.releases"
    if [[ -f "$f" ]]; then tail -n 20 "$f"; else echo "no release recorded yet for $env_name"; fi
    ;;
  *) refuse "unknown action '${action}' (deploy | rollback | releases)" ;;
esac
