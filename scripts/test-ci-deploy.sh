#!/usr/bin/env bash
# Tests deploy/ci-entry.sh (the server's forced command) and deploy/ci-ssh.sh (the runner's SSH call) with stand-ins for git, ssh and deploy/ops.sh (DEP-08).
# What it proves: only the three allowed requests run; anything else, and any character outside letters, digits, space, dot, dash and underscore, is refused before anything is
# executed; a deploy needs a full commit sha that is on origin/main; production passes CONFIRM=prod; two deploys never overlap; the SSH call checks the host key strictly, uses
# the key from a mode-600 temp file that is gone afterwards, and never prints the secrets. It does not prove a real SSH login or the real ops.sh (scripts/test-ops.sh does that).
# Usage: bash scripts/test-ci-deploy.sh
set -uo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; failn=0
ok() { echo "ok   $*"; pass=$((pass + 1)); }
bad() { echo "FAIL $*"; failn=$((failn + 1)); }
SHA="0123456789abcdef0123456789abcdef01234567"

# ---------- the server side ----------
REPO="$T/repo"; mkdir -p "$REPO/deploy" "$T/bin"
cat >"$REPO/deploy/ops.sh" <<'X'
#!/usr/bin/env bash
echo "ops $1 ENV=${ENV:-} TAG=${TAG:-} CONFIRM=${CONFIRM:-}" >>"$OPS_LOG"
[[ -z "${OPS_FAIL:-}" ]] || { echo "ops: failed" >&2; exit 1; }
X
cat >"$T/bin/git" <<'X'
#!/usr/bin/env bash
echo "git $*" >>"$GIT_LOG"
case "$1" in
  fetch) [[ -z "${GIT_FETCH_FAIL:-}" ]] ;;
  merge-base) [[ "${3:-}" != "$GIT_NOT_ON_MAIN" ]] ;;
  checkout) [[ -z "${GIT_CHECKOUT_FAIL:-}" ]] ;;
esac
X
chmod +x "$REPO/deploy/ops.sh" "$T/bin/git"
export OPS_LOG="$T/ops.log" GIT_LOG="$T/git.log"
entry() { : >"$OPS_LOG"; : >"$GIT_LOG"; env PATH="$T/bin:$PATH" JOBHOT_DIR="$REPO" SSH_ORIGINAL_COMMAND="$1" bash deploy/ci-entry.sh 2>"$T/err" >"$T/out"; echo $?; }
refused() { local label=$1 cmd=$2 rc; rc="$(entry "$cmd")"; if [[ "$rc" == "126" && ! -s "$OPS_LOG" && ! -s "$GIT_LOG" ]]; then ok "$label"; else bad "$label (rc $rc; ops: $(cat "$OPS_LOG"); git: $(cat "$GIT_LOG"); err: $(cat "$T/err"))"; fi; }

rc="$(entry "deploy staging $SHA")"
if [[ "$rc" == "0" ]] && grep -q "ops deploy ENV=staging TAG=$SHA CONFIRM=$" "$OPS_LOG"; then ok "deploy staging runs ops.sh deploy with ENV=staging, TAG=<sha> and no CONFIRM"; else bad "deploy staging ($rc: $(cat "$OPS_LOG") $(cat "$T/err"))"; fi
grep -q "git merge-base --is-ancestor $SHA origin/main" "$GIT_LOG" && grep -q "git checkout --quiet --detach $SHA" "$GIT_LOG" && ok "it checks the commit is on origin/main, then checks it out detached" || bad "it checks the commit is on origin/main, then checks it out ($(cat "$GIT_LOG"))"
rc="$(entry "deploy production $SHA")"
grep -q "ops deploy ENV=prod TAG=$SHA CONFIRM=prod" "$OPS_LOG" && ok "production maps to ENV=prod and passes CONFIRM=prod (the approval happened in GitHub)" || bad "production maps to ENV=prod with CONFIRM=prod ($(cat "$OPS_LOG"))"
rc="$(entry "rollback production")"; grep -q "ops rollback ENV=prod TAG= CONFIRM=prod" "$OPS_LOG" && ok "rollback without a tag goes to the release before the current one" || bad "rollback without a tag ($(cat "$OPS_LOG"))"
rc="$(entry "rollback staging v1.2.3")"; grep -q "ops rollback ENV=staging TAG=v1.2.3 CONFIRM=" "$OPS_LOG" && ok "rollback to a named tag" || bad "rollback to a named tag ($(cat "$OPS_LOG"))"
mkdir -p "$REPO/deploy/.state"; printf '2026-12-16T01:00:00Z deploy abc\n' >"$REPO/deploy/.state/prod.releases"
rc="$(entry "releases production")"; grep -q "deploy abc" "$T/out" && [[ ! -s "$OPS_LOG" ]] && ok "releases prints the history and runs nothing" || bad "releases prints the history ($rc: $(cat "$T/out"))"

refused "no command at all is refused" ""
refused "an unknown action is refused" "shell staging"
refused "a missing environment is refused" "deploy $SHA"
refused "an unknown environment is refused" "deploy qa $SHA"
refused "a deploy without a sha is refused" "deploy staging"
refused "a deploy with a short sha is refused" "deploy staging 0123456"
refused "a deploy with a tag name instead of a sha is refused" "deploy staging latest"
refused "an upper-case sha is refused" "deploy staging ${SHA^^}"
refused "an extra word is refused" "deploy staging $SHA extra"
for bad_cmd in "deploy staging $SHA; id" "deploy staging \$(id)" "deploy staging $SHA && ls" "rollback staging \`id\`" "rollback staging a|b" "rollback staging ../x" "rollback staging a>b" "rollback staging 'x'" "deploy staging $SHA"$'\n'"id"; do
  refused "metacharacters are refused before anything runs: $(printf '%q' "$bad_cmd" | cut -c1-40)" "$bad_cmd"
done
refused "a rollback tag that starts with a dash is refused" "rollback staging -rf"
refused "releases with a tag is refused" "releases staging v1"

: >"$OPS_LOG"; : >"$GIT_LOG"
rc="$(env GIT_NOT_ON_MAIN="$SHA" PATH="$T/bin:$PATH" JOBHOT_DIR="$REPO" SSH_ORIGINAL_COMMAND="deploy production $SHA" bash deploy/ci-entry.sh 2>"$T/err" >/dev/null; echo $?)"
[[ "$rc" == "126" && ! -s "$OPS_LOG" ]] && grep -q "not on origin/main" "$T/err" && ok "a commit that is not on origin/main is never deployed" || bad "a commit that is not on origin/main is never deployed ($rc)"
rc="$(env GIT_FETCH_FAIL=1 PATH="$T/bin:$PATH" JOBHOT_DIR="$REPO" SSH_ORIGINAL_COMMAND="deploy staging $SHA" bash deploy/ci-entry.sh 2>"$T/err" >/dev/null; echo $?)"
[[ "$rc" != "0" && ! -s "$OPS_LOG" ]] && ok "a failing git fetch stops the deploy before ops.sh" || bad "a failing git fetch stops the deploy ($rc)"
: >"$OPS_LOG"; rc="$(env OPS_FAIL=1 PATH="$T/bin:$PATH" JOBHOT_DIR="$REPO" SSH_ORIGINAL_COMMAND="deploy staging $SHA" bash deploy/ci-entry.sh 2>/dev/null >/dev/null; echo $?)"
[[ "$rc" == "1" ]] && ok "a failing ops.sh deploy fails the request (the CI job turns red)" || bad "a failing ops.sh deploy fails the request ($rc)"
rc="$(env PATH="$T/bin:$PATH" JOBHOT_DIR="$T/nothing" SSH_ORIGINAL_COMMAND="deploy staging $SHA" bash deploy/ci-entry.sh 2>&1 >/dev/null; echo $?)"; [[ "$rc" == *126 ]] && ok "a wrong JOBHOT_DIR is refused" || bad "a wrong JOBHOT_DIR is refused"
# two deploys at the same time: the second is refused while the first holds the lock
cat >"$REPO/deploy/ops.sh" <<'X'
#!/usr/bin/env bash
sleep 2
X
( env PATH="$T/bin:$PATH" JOBHOT_DIR="$REPO" SSH_ORIGINAL_COMMAND="deploy staging $SHA" bash deploy/ci-entry.sh >/dev/null 2>&1 ) & sleep 0.7
rc="$(env PATH="$T/bin:$PATH" JOBHOT_DIR="$REPO" SSH_ORIGINAL_COMMAND="deploy production $SHA" bash deploy/ci-entry.sh 2>"$T/err" >/dev/null; echo $?)"
wait; [[ "$rc" == "126" ]] && grep -q "another deploy" "$T/err" && ok "a second request while a deploy is running is refused" || bad "a second request while a deploy is running is refused ($rc: $(cat "$T/err"))"

# ---------- the runner side ----------
cat >"$T/bin/ssh" <<'X'
#!/usr/bin/env bash
echo "$*" >"$SSH_ARGS"
key=""; kh=""; prev=""
for a in "$@"; do
  [[ "$prev" == "-i" ]] && key="$a"
  [[ "$a" == UserKnownHostsFile=* ]] && kh="${a#UserKnownHostsFile=}"
  prev="$a"
done
echo "$key" >"$SSH_KEYFILE_PATH"
stat -c %a "$key" >"$SSH_KEYMODE"; cat "$key" >"$SSH_KEYBODY"; cat "$kh" >"$SSH_KHBODY"
[[ -z "${SSH_FAIL:-}" ]]
X
chmod +x "$T/bin/ssh"
export SSH_ARGS="$T/ssh.args" SSH_KEYFILE_PATH="$T/keypath" SSH_KEYMODE="$T/keymode" SSH_KEYBODY="$T/keybody" SSH_KHBODY="$T/khbody"
cissh() { env PATH="$T/bin:$PATH" DEPLOY_HOST="${HOST:-deploy.example.test}" DEPLOY_USER="${USR:-deploy}" DEPLOY_SSH_KEY="${KEY:-PRIVATE-KEY-MATERIAL}" DEPLOY_KNOWN_HOSTS="${KH:-deploy.example.test ssh-ed25519 AAAAHOST}" ${PORT:+DEPLOY_PORT=$PORT} bash deploy/ci-ssh.sh "$@" 2>"$T/sshout" >"$T/sshstd"; echo $?; }
rc="$(cissh deploy staging "$SHA")"
args="$(cat "$SSH_ARGS" 2>/dev/null)"
[[ "$rc" == "0" ]] && ok "a deploy request is sent over ssh" || bad "a deploy request is sent over ssh ($rc: $(cat "$T/sshout"))"
[[ "$args" == *"deploy@deploy.example.test deploy staging $SHA" ]] && ok "the remote command is exactly '<action> <env> <tag>'" || bad "the remote command is exactly '<action> <env> <tag>' ($args)"
for opt in StrictHostKeyChecking=yes BatchMode=yes IdentitiesOnly=yes; do [[ "$args" == *"-o $opt"* ]] && ok "ssh runs with $opt" || bad "ssh runs with $opt"; done
[[ "$args" != *"StrictHostKeyChecking=no"* && "$args" != *"UserKnownHostsFile=/dev/null"* ]] && ok "the host key is never accepted blindly" || bad "the host key is never accepted blindly"
[[ "$(cat "$SSH_KEYMODE")" == "600" ]] && ok "the key file is mode 600 while ssh runs" || bad "the key file is mode 600 ($(cat "$SSH_KEYMODE"))"
[[ "$(cat "$SSH_KEYBODY")" == "PRIVATE-KEY-MATERIAL" && "$(cat "$SSH_KHBODY")" == "deploy.example.test ssh-ed25519 AAAAHOST" ]] && ok "the key and the known-hosts line come from the secrets" || bad "the key and known-hosts content"
[[ ! -e "$(cat "$SSH_KEYFILE_PATH")" ]] && ok "the key file is gone afterwards" || bad "the key file is gone afterwards"
grep -q "PRIVATE-KEY-MATERIAL" "$T/sshout" "$T/sshstd" && bad "the key is never printed" || ok "the key is never printed"
[[ "$args" == *"-p 22"* ]] && ok "the default port is 22" || bad "the default port is 22"
rc="$(PORT=2222 cissh rollback production)"; [[ "$(cat "$SSH_ARGS")" == *"-p 2222"* && "$(cat "$SSH_ARGS")" == *"deploy@deploy.example.test rollback production" ]] && ok "DEPLOY_PORT is used, a rollback sends 'rollback production'" || bad "DEPLOY_PORT and rollback ($(cat "$SSH_ARGS"))"
rc="$(SSH_FAIL=1 cissh deploy staging "$SHA")"; [[ "$rc" != "0" ]] && ok "a failing ssh fails the step" || bad "a failing ssh fails the step"
rc="$(env PATH="$T/bin:$PATH" DEPLOY_HOST=h DEPLOY_USER=u DEPLOY_SSH_KEY=k bash deploy/ci-ssh.sh deploy staging "$SHA" 2>"$T/e" >/dev/null; echo $?)"; [[ "$rc" != "0" ]] && grep -q "DEPLOY_KNOWN_HOSTS is not set" "$T/e" && ok "a missing DEPLOY_KNOWN_HOSTS is refused (no first-sight trust)" || bad "a missing DEPLOY_KNOWN_HOSTS is refused"
for v in DEPLOY_HOST DEPLOY_USER DEPLOY_SSH_KEY; do
  rc="$(env -u "$v" PATH="$T/bin:$PATH" DEPLOY_HOST=h DEPLOY_USER=u DEPLOY_SSH_KEY=k DEPLOY_KNOWN_HOSTS=x "$v"= bash deploy/ci-ssh.sh deploy staging "$SHA" 2>/dev/null >/dev/null; echo $?)"; [[ "$rc" != "0" ]] && ok "an empty $v is refused" || bad "an empty $v is refused"
done
rc="$(HOST='-oProxyCommand=id' cissh deploy staging "$SHA")"; [[ "$rc" != "0" ]] && ok "a host that looks like an ssh option is refused" || bad "a host that looks like an ssh option is refused"
rc="$(USR='root;id' cissh deploy staging "$SHA")"; [[ "$rc" != "0" ]] && ok "a user name with metacharacters is refused" || bad "a user name with metacharacters is refused"
rc="$(PORT='22;id' cissh deploy staging "$SHA")"; [[ "$rc" != "0" ]] && ok "a non-numeric port is refused" || bad "a non-numeric port is refused"
rc="$(cissh deploy staging 'x;id')"; [[ "$rc" != "0" ]] && ok "a tag with metacharacters is refused" || bad "a tag with metacharacters is refused"
rc="$(cissh deploy qa "$SHA")"; [[ "$rc" != "0" ]] && ok "an unknown environment is refused" || bad "an unknown environment is refused"
rc="$(cissh nuke staging)"; [[ "$rc" != "0" ]] && ok "an unknown action is refused" || bad "an unknown action is refused"

echo; echo "$pass passed, $failn failed"; [[ $failn -eq 0 ]]
