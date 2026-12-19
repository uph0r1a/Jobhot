#!/usr/bin/env bash
# Server hardening for a Debian/Ubuntu host that runs the JobHot compose stack (DEP-12; the explanation is docs/server-hardening.md).
#
#   sudo bash deploy/harden-host.sh check                         read-only: one PASS or FAIL line per control, exit 1 if anything fails
#   sudo ADMIN_USER=deploy bash deploy/harden-host.sh apply       make the host match; safe to run again (it only rewrites files it owns)
#   DRY_RUN=1 ADMIN_USER=deploy bash deploy/harden-host.sh apply  print what would be done, change nothing (needs no root)
#
# What `apply` sets up, and `check` verifies (the numbers are the sections of docs/server-hardening.md):
#   1. SSH: keys only, no root login, no keyboard-interactive, few tries, only ADMIN_USER may log in. Written as /etc/ssh/sshd_config.d/00-jobhot-hardening.conf:
#      sshd uses the FIRST value it reads, so the 00- prefix beats the files cloud images add (50-cloud-init.conf) and the main sshd_config.
#   2. Firewall (ufw): deny incoming, allow SSH (rate limited), 80/tcp, 443/tcp, 443/udp (HTTP/3). Nothing else.
#   3. Docker: no container publishes anything but 80 and 443 to the world (Docker's own firewall rules bypass ufw, so ufw alone proves nothing about this).
#   4. unattended-upgrades: security updates install by themselves; it never reboots (see the docs: the kernel needs a reboot YOU schedule).
#   5. fail2ban: the sshd jail is on (4 failures in 10 minutes ban the address for an hour).
#
# Lock-out protection: `apply` refuses to touch SSH unless ADMIN_USER exists, is not root, can use sudo, and has at least one key in ~/.ssh/authorized_keys; it opens the
# firewall for SSH before it turns the firewall on; it checks the new SSH configuration with `sshd -t` and against `sshd -T` before reloading, and puts the old
# state back if either fails. Reloading SSH does not drop the session you are in: keep it open and test a SECOND login before you close it.
#
# Settings (environment): ADMIN_USER (apply only), SSH_ALLOW_USERS (default: ADMIN_USER; space separated), DRY_RUN=1, ETC (default /etc; for tests).
# Tested by scripts/test-harden-host.sh with stand-ins for sshd, ufw, systemctl, apt and docker. NOT run on a real server yet: TEST.md (DEP-12).
set -uo pipefail

ETC="${ETC:-/etc}"
DRY_RUN="${DRY_RUN:-0}"
MODE="${1:-}"
PASS=0; FAIL=0

say()  { echo "$*"; }
pass() { PASS=$((PASS + 1)); echo "PASS  $1"; }
fail() { FAIL=$((FAIL + 1)); echo "FAIL  $1"; }
die()  { echo "REFUSED: $*" >&2; exit 1; }
# act "<what>" <command...>: runs the command, or only prints it in a dry run.
act() { local what="$1"; shift; if [[ "$DRY_RUN" == 1 ]]; then echo "would: $what"; else echo "do:    $what"; "$@" || die "'$what' failed"; fi; }
has() { command -v "$1" >/dev/null 2>&1; }

SSH_D="$ETC/ssh/sshd_config.d"
SSH_FILE="$SSH_D/00-jobhot-hardening.conf"
F2B_FILE="$ETC/fail2ban/jail.d/jobhot-sshd.local"
APT_AUTO="$ETC/apt/apt.conf.d/20auto-upgrades"
APT_JOBHOT="$ETC/apt/apt.conf.d/52jobhot-unattended-upgrades"

ssh_ports() { sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' | sort -un; }

# ---------------------------------------------------------------- checks (read-only)
check_ssh() {
  if ! has sshd; then fail "ssh: sshd is not installed here (is this the server?)"; return; fi
  local eff; eff="$(sshd -T 2>/dev/null)" || { fail "ssh: 'sshd -T' failed (run as root; is the configuration valid?)"; return; }
  local key want got
  for pair in "permitrootlogin no" "passwordauthentication no" "kbdinteractiveauthentication no" "pubkeyauthentication yes" "permitemptypasswords no" "x11forwarding no"; do
    key="${pair% *}"; want="${pair#* }"
    got="$(awk -v k="$key" '$1 == k { print $2; exit }' <<<"$eff")"
    [[ "$got" == "$want" ]] && pass "ssh: $key is $want" || fail "ssh: $key is '${got:-unset}', want $want (a file read before 00-jobhot-hardening.conf, or the main sshd_config, wins: run apply)"
  done
  got="$(awk '$1 == "maxauthtries" { print $2; exit }' <<<"$eff")"
  [[ -n "$got" && "$got" -le 4 ]] && pass "ssh: maxauthtries is $got (at most 4)" || fail "ssh: maxauthtries is '${got:-unset}', want 4 or less"
  grep -q '^allowusers ' <<<"$eff" && pass "ssh: only listed users may log in (allowusers)" || fail "ssh: allowusers is not set, so every account with a key or password can log in"
}

check_firewall() {
  if ! has ufw; then fail "firewall: ufw is not installed"; return; fi
  local verbose; verbose="$(ufw status verbose 2>&1)"
  grep -q '^Status: active' <<<"$verbose" && pass "firewall: ufw is active" || { fail "firewall: ufw is not active (apply, or: ufw enable)"; return; }
  grep -Eq '^Default: deny \(incoming\)' <<<"$verbose" && pass "firewall: incoming is denied by default" || fail "firewall: the default for incoming is not deny"
  local -a ssh; mapfile -t ssh < <(ssh_ports); [[ ${#ssh[@]} -gt 0 ]] || ssh=(22)
  local rules bad="" to
  rules="$(ufw status 2>&1 | awk '/^--/ { on = 1; next } on && NF { print $1 }' | sort -u)"
  while read -r to; do
    [[ -z "$to" ]] && continue
    case "$to" in
      80/tcp|443/tcp|443/udp|443|OpenSSH) continue ;;
      "(v6)") continue ;;
    esac
    local ok=0 p
    for p in "${ssh[@]}"; do [[ "$to" == "$p" || "$to" == "$p/tcp" ]] && ok=1; done
    [[ $ok == 1 ]] || bad="$bad $to"
  done <<<"$rules"
  [[ -z "$bad" ]] && pass "firewall: only SSH, 80/tcp, 443/tcp and 443/udp are allowed" || fail "firewall: other ports are open:$bad (ufw status numbered; ufw delete <n>)"
}

check_docker_ports() {
  if ! has docker; then say "skip  docker: not installed (yet), nothing is published"; return; fi
  local lines; lines="$(docker ps --format '{{.Names}}|{{.Ports}}' 2>/dev/null)" || { fail "docker: 'docker ps' failed (run as root or as a user in the docker group)"; return; }
  local bad="" name ports item host port proto
  while IFS='|' read -r name ports; do
    [[ -z "$name" ]] && continue
    IFS=',' read -ra items <<<"$ports"
    for item in "${items[@]}"; do
      item="${item# }"; [[ "$item" == *"->"* ]] || continue
      host="${item%%->*}"; proto="${item##*/}"; port="${host##*:}"
      [[ "$host" == 127.0.0.1:* || "$host" == "[::1]:"* ]] && continue
      case "$port/$proto" in 80/tcp|443/tcp|443/udp) ;; *) bad="$bad $name:$port/$proto" ;; esac
    done
  done <<<"$lines"
  [[ -z "$bad" ]] && pass "docker: no container is published to the world except on 80 and 443" || fail "docker: published to every address:$bad (remove its ports: or bind it to 127.0.0.1)"
}

check_updates() {
  local v
  if has apt-config; then
    v="$(apt-config shell U APT::Periodic::Unattended-Upgrade/s L APT::Periodic::Update-Package-Lists/s 2>/dev/null)"
    grep -q "^U='1'" <<<"$v" && pass "updates: unattended security upgrades are switched on" || fail "updates: APT::Periodic::Unattended-Upgrade is not 1"
    grep -q "^L='1'" <<<"$v" && pass "updates: the package lists refresh daily" || fail "updates: APT::Periodic::Update-Package-Lists is not 1"
  else
    fail "updates: apt-config not found (this script is for Debian and Ubuntu)"
  fi
  if has dpkg && dpkg -s unattended-upgrades >/dev/null 2>&1; then pass "updates: unattended-upgrades is installed"; else fail "updates: unattended-upgrades is not installed"; fi
  if has systemctl && systemctl is-enabled unattended-upgrades >/dev/null 2>&1; then pass "updates: the unattended-upgrades service is enabled"; else fail "updates: the unattended-upgrades service is not enabled"; fi
  has apt-config && { v="$(apt-config dump 2>/dev/null | grep -i '^Unattended-Upgrade::Automatic-Reboot ')"; grep -qi '"true"' <<<"$v" && fail "updates: Automatic-Reboot is on: the stack would go down at a time you did not choose" || pass "updates: it never reboots by itself"; }
}

check_fail2ban() {
  if ! has fail2ban-client; then fail "fail2ban: not installed"; return; fi
  if has systemctl && systemctl is-active fail2ban >/dev/null 2>&1; then pass "fail2ban: the service is running"; else fail "fail2ban: the service is not running"; return; fi
  fail2ban-client status sshd >/dev/null 2>&1 && pass "fail2ban: the sshd jail is on" || fail "fail2ban: there is no sshd jail"
}

run_checks() {
  check_ssh; check_firewall; check_docker_ports; check_updates; check_fail2ban
  echo; echo "$PASS passed, $FAIL failed"
  [[ $FAIL == 0 ]]
}

# ---------------------------------------------------------------- apply
write_file() { # write_file <path> <content>: only touches the file when the content differs; keeps one .bak of what was there
  local path="$1" content="$2"
  if [[ -f "$path" && "$(cat "$path")" == "$content" ]]; then echo "same:  $path"; return 0; fi
  if [[ "$DRY_RUN" == 1 ]]; then echo "would: write $path"; return 0; fi
  mkdir -p "$(dirname "$path")" || die "cannot create $(dirname "$path")"
  [[ -f "$path" ]] && cp -p "$path" "$path.bak"
  printf '%s\n' "$content" >"$path" || die "cannot write $path"
  echo "wrote: $path"
}

need_admin() {
  [[ -n "${ADMIN_USER:-}" ]] || die "set ADMIN_USER=<the account you log in with every day>: after this, it is the ONLY account that can use SSH"
  [[ "$ADMIN_USER" != root ]] || die "ADMIN_USER must not be root"
  id "$ADMIN_USER" >/dev/null 2>&1 || die "there is no account '$ADMIN_USER' (docs/deploy.md section 3.3 creates it)"
  local home; home="$(getent passwd "$ADMIN_USER" | cut -d: -f6)"
  [[ -s "$home/.ssh/authorized_keys" ]] && grep -Eq '^(ssh-|ecdsa-|sk-)' "$home/.ssh/authorized_keys" || die "$ADMIN_USER has no public key in $home/.ssh/authorized_keys: with passwords off you could not log in again"
  id -nG "$ADMIN_USER" | tr ' ' '\n' | grep -Eqx 'sudo|wheel|admin' || die "$ADMIN_USER is not in the sudo group: you could not become root after the root login is closed"
}

apply_ssh() {
  local users="${SSH_ALLOW_USERS:-$ADMIN_USER}" conf prev=""
  conf="# Written by deploy/harden-host.sh (DEP-12). Read first (00-), so these values win over every later file. Change it there, not here.
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
PermitEmptyPasswords no
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
AllowUsers $users"
  # Old releases (Debian 11, Ubuntu 20.04) do not read sshd_config.d unless the main file includes it, and it has to come before everything else.
  local main="$ETC/ssh/sshd_config"
  if [[ -f "$main" ]] && ! grep -Eqi '^\s*Include\s+.*sshd_config\.d' "$main"; then
    if [[ "$DRY_RUN" == 1 ]]; then echo "would: add 'Include $SSH_D/*.conf' to the top of $main"
    else cp -p "$main" "$main.jobhot.bak"; sed -i "1i Include $SSH_D/*.conf" "$main"; echo "wrote: $main (Include line at the top; copy in $main.jobhot.bak)"; fi
  fi
  [[ -f "$SSH_FILE" ]] && prev="$(cat "$SSH_FILE")"
  write_file "$SSH_FILE" "$conf"
  [[ "$DRY_RUN" == 1 ]] && { echo "would: sshd -t, check the effective values with sshd -T, reload ssh"; return; }
  local restore='if [[ -n "$prev" ]]; then printf "%s\n" "$prev" >"$SSH_FILE"; else rm -f "$SSH_FILE"; fi'
  if ! sshd -t; then eval "$restore"; die "sshd rejects the new configuration; the old one is back and SSH was not reloaded"; fi
  local before_fail=$FAIL
  check_ssh >/dev/null
  if [[ $FAIL != "$before_fail" ]]; then eval "$restore"; FAIL=$before_fail; die "sshd -T does not show the hardened values (something read earlier still wins; see 'check'); the old file is back and SSH was not reloaded"; fi
  PASS=0; FAIL=0
  { systemctl reload ssh || systemctl reload sshd; } || die "could not reload SSH"
  echo "done:  SSH reloaded. Keep THIS session open and log in again from a second terminal as $ADMIN_USER before you close it."
}

apply_firewall() {
  local -a ports; mapfile -t ports < <(ssh_ports); [[ ${#ports[@]} -gt 0 ]] || ports=(22)
  act "ufw: deny incoming, allow outgoing" bash -c 'ufw default deny incoming && ufw default allow outgoing'
  local p
  # SSH first: the firewall is only switched on after it, so enabling it can never cut this session off.
  for p in "${ports[@]}"; do act "ufw: allow SSH on $p/tcp (rate limited: 6 new connections per 30 seconds per address)" ufw limit "$p/tcp"; done
  act "ufw: allow 80/tcp" ufw allow 80/tcp
  act "ufw: allow 443/tcp" ufw allow 443/tcp
  act "ufw: allow 443/udp (HTTP/3)" ufw allow 443/udp
  act "ufw: switch on" ufw --force enable
}

apply_updates() {
  write_file "$APT_AUTO" 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";'
  write_file "$APT_JOBHOT" '// Written by deploy/harden-host.sh (DEP-12). The origins (security updates only) come from the package'"'"'s own 50unattended-upgrades.
// Never reboot by itself: the compose stack restarts on boot, but at a time you did not pick. Kernel updates wait until you reboot (docs/server-hardening.md).
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";'
  act "enable the unattended-upgrades service" systemctl enable --now unattended-upgrades
}

apply_fail2ban() {
  local -a ports; mapfile -t ports < <(ssh_ports); [[ ${#ports[@]} -gt 0 ]] || ports=(22)
  local port; port="$(IFS=,; echo "${ports[*]}")"
  write_file "$F2B_FILE" "# Written by deploy/harden-host.sh (DEP-12).
[sshd]
enabled  = true
port     = $port
backend  = systemd
maxretry = 4
findtime = 10m
bantime  = 1h"
  act "enable fail2ban at boot and start it" systemctl enable --now fail2ban
  act "restart fail2ban so it reads the new jail" systemctl restart fail2ban
}

apply_all() {
  [[ "$DRY_RUN" == 1 || "$EUID" == 0 || "$ETC" != /etc ]] || die "run it as root (sudo)"
  has sshd || [[ "$DRY_RUN" == 1 ]] || die "openssh-server is not installed: this is not the server (or install it first)"
  need_admin
  local -a missing=(); local pkg
  for pkg in ufw unattended-upgrades fail2ban; do dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg"); done
  if [[ ${#missing[@]} -gt 0 ]]; then act "install ${missing[*]}" env DEBIAN_FRONTEND=noninteractive apt-get install -y "${missing[@]}"; fi
  apply_ssh
  apply_firewall
  apply_updates
  apply_fail2ban
  echo
  if [[ "$DRY_RUN" == 1 ]]; then echo "Dry run: nothing was changed."; return 0; fi
  echo "Checking the result:"; PASS=0; FAIL=0; run_checks
}

case "$MODE" in
  check) [[ "$EUID" == 0 ]] || say "note: not root, so sshd -T and ufw may refuse to answer and show up as FAIL"; run_checks ;;
  apply) apply_all ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
