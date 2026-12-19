#!/usr/bin/env bash
# DEP-12: tests deploy/harden-host.sh against stand-ins for sshd, ufw, systemctl, apt, dpkg, fail2ban-client, docker, id and getent (no root, no real server).
# The stand-ins keep their state in files, so a second run sees what the first one did. They prove the script's logic and its lock-out protections; they do NOT
# prove what a real sshd or ufw does: that is the owner's run (TEST.md, DEP-12).
#   bash scripts/test-harden-host.sh
set -uo pipefail
cd "$(dirname "$0")/.."
SCRIPT="$PWD/deploy/harden-host.sh"
PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok   $1"; }; bad() { FAIL=$((FAIL+1)); echo "FAIL $1"; }
has()  { [[ "$3" == *"$2"* ]] && ok "$1" || bad "$1 (wanted '$2')"; }
hasnt() { [[ "$3" != *"$2"* ]] && ok "$1" || bad "$1 (did not want '$2')"; }
eq()   { [[ "$2" == "$3" ]] && ok "$1" || bad "$1 (got '$3', wanted '$2')"; }

new_host() { # a clean, unhardened host in a fresh directory; sets W, S (stand-in state), ETC, PATH
  W="$(mktemp -d)"; S="$W/state"; export ETC="$W/etc"; BIN="$W/bin"
  mkdir -p "$S" "$BIN" "$ETC/ssh/sshd_config.d" "$ETC/apt/apt.conf.d" "$ETC/fail2ban/jail.d" "$W/home/deploy/.ssh"
  echo "Include /etc/ssh/sshd_config.d/*.conf" >"$ETC/ssh/sshd_config"
  echo "ssh-ed25519 AAAAC3Nza test@laptop" >"$W/home/deploy/.ssh/authorized_keys"
  echo "deploy:x:1000:1000::$W/home/deploy:/bin/bash" >"$S/passwd"; echo "deploy sudo docker" >"$S/groups"
  : >"$S/calls"; echo "ufw unattended-upgrades fail2ban" >"$S/pkgs"
  printf 'default deny\n' >"$S/ufw_default"; : >"$S/ufw_rules"; echo inactive >"$S/ufw_state"
  : >"$S/docker_ps"
  cat >"$BIN/sshd" <<'X'
#!/usr/bin/env bash
echo "sshd $*" >>"$S/calls"
case "$1" in
  -t) exit "$(cat "$S/sshd_t_rc" 2>/dev/null || echo 0)" ;;
  -T) declare -A v=([permitrootlogin]=yes [passwordauthentication]=yes [kbdinteractiveauthentication]=yes [pubkeyauthentication]=yes [permitemptypasswords]=no [x11forwarding]=yes [maxauthtries]=6 [port]=22)
      for f in "$ETC"/ssh/sshd_config.d/*.conf; do [[ -f "$f" ]] || continue
        while read -r k val; do [[ -z "$k" || "$k" == \#* ]] && continue; k="${k,,}"; [[ "$k" == allowusers ]] && { echo "allowusers $val" >"$S/allow"; continue; }; v[$k]="$val"; done <"$f"; done
      [[ -n "${STUB_FORCE_PASSWORD:-}" ]] && v[passwordauthentication]=yes
      for k in "${!v[@]}"; do echo "$k ${v[$k]}"; done; [[ -f "$S/allow" ]] && cat "$S/allow"; exit 0 ;;
esac
X
  cat >"$BIN/ufw" <<'X'
#!/usr/bin/env bash
echo "ufw $*" >>"$S/calls"
args=("$@"); [[ "${args[0]}" == --force ]] && args=("${args[@]:1}")
case "${args[0]} ${args[1]:-}" in
  "default deny") echo deny >"$S/ufw_in" ;;
  "default allow") ;;
  "limit "*|"allow "*) echo "${args[1]} ${args[0]^^}" >>"$S/ufw_rules" ;;
  "enable ") echo active >"$S/ufw_state" ;;
  "status verbose") [[ "$(cat "$S/ufw_state")" == active ]] && echo "Status: active" || echo "Status: inactive"; echo "Default: $(cat "$S/ufw_in" 2>/dev/null || echo allow) (incoming), allow (outgoing), disabled (routed)" ;;
  "status ") [[ "$(cat "$S/ufw_state")" == active ]] && echo "Status: active"; echo "To  Action  From"; echo "--  ------  ----"; while read -r to act; do echo "$to   $act IN   Anywhere"; echo "$to (v6)   $act IN   Anywhere (v6)"; done <"$S/ufw_rules" ;;
esac
X
  cat >"$BIN/systemctl" <<'X'
#!/usr/bin/env bash
echo "systemctl $*" >>"$S/calls"
case "$1" in
  is-enabled|is-active) grep -qx "$2" "$S/units" 2>/dev/null ;;
  enable) [[ "$2" == --now ]] && echo "$3" >>"$S/units" ;;
  reload|restart) [[ "$1" == restart ]] && echo "$2" >>"$S/units"; exit 0 ;;
esac
X
  cat >"$BIN/apt-get" <<'X'
#!/usr/bin/env bash
echo "apt-get $*" >>"$S/calls"; for p in "$@"; do [[ "$p" == -* || "$p" == install ]] || echo " $p" >>"$S/pkgs"; done
X
  cat >"$BIN/dpkg" <<'X'
#!/usr/bin/env bash
grep -qw -- "$2" "$S/pkgs"
X
  cat >"$BIN/apt-config" <<'X'
#!/usr/bin/env bash
# reads the files the script wrote, like the real tool would
cat "$ETC"/apt/apt.conf.d/* 2>/dev/null | tr -d ';' | sed 's/^\(.*\) "\(.*\)"$/\1 \2/' >"$S/aptcfg"
if [[ "$1" == shell ]]; then
  u="$(awk '$1=="APT::Periodic::Unattended-Upgrade"{print $2}' "$S/aptcfg")"; l="$(awk '$1=="APT::Periodic::Update-Package-Lists"{print $2}' "$S/aptcfg")"
  echo "U='${u:-0}'"; echo "L='${l:-0}'"
else
  awk '$1=="Unattended-Upgrade::Automatic-Reboot"{printf "%s \"%s\";\n",$1,$2}' "$S/aptcfg"
fi
X
  cat >"$BIN/fail2ban-client" <<'X'
#!/usr/bin/env bash
grep -q '^enabled *= *true' "$ETC/fail2ban/jail.d/jobhot-sshd.local" 2>/dev/null && grep -qx fail2ban "$S/units" 2>/dev/null
X
  cat >"$BIN/docker" <<'X'
#!/usr/bin/env bash
cat "$S/docker_ps"
X
  cat >"$BIN/id" <<'X'
#!/usr/bin/env bash
case "$1" in
  -nG) u="$2"; grep "^$u " "$S/groups" | cut -d' ' -f2- ;;
  *) grep -q "^$1:" "$S/passwd" ;;
esac
X
  cat >"$BIN/getent" <<'X'
#!/usr/bin/env bash
grep "^$2:" "$S/passwd"
X
  chmod +x "$BIN"/*
  export S PATH="$BIN:$PATH"
}
hard() { ADMIN_USER=deploy bash "$SCRIPT" "$@" 2>&1; }
calls() { cat "$S/calls"; }
line_of() { grep -n -- "$1" "$S/calls" | head -1 | cut -d: -f1; }

# 1. a clean host fails every area
new_host
out="$(bash "$SCRIPT" check)"; rc=$?
eq "check exits 1 on a clean host" 1 "$rc"
for area in "ssh: permitrootlogin" "ssh: passwordauthentication" "ssh: allowusers" "firewall: ufw is not active" "updates: APT::Periodic::Unattended-Upgrade" "fail2ban: the service is not running"; do has "clean host fails: $area" "FAIL  $area" "$out"; done

# 2. dry run changes nothing and calls nothing that changes anything
new_host
out="$(DRY_RUN=1 hard apply)"; rc=$?
eq "dry run exits 0" 0 "$rc"
has "dry run says what it would do" "would: write $ETC/ssh/sshd_config.d/00-jobhot-hardening.conf" "$out"
[[ ! -e "$ETC/ssh/sshd_config.d/00-jobhot-hardening.conf" && ! -e "$ETC/fail2ban/jail.d/jobhot-sshd.local" ]] && ok "dry run wrote no file" || bad "dry run wrote a file"
hasnt "dry run ran no ufw command" "ufw " "$(calls)"; hasnt "dry run reloaded nothing" "reload" "$(calls)"

# 3. the lock-out protections
new_host; out="$(bash "$SCRIPT" apply 2>&1)"; rc=$?; eq "refuses without ADMIN_USER" 1 "$rc"; has "and says why" "set ADMIN_USER" "$out"
new_host; out="$(ADMIN_USER=root bash "$SCRIPT" apply 2>&1)"; has "refuses root as the admin" "must not be root" "$out"
new_host; out="$(ADMIN_USER=nobodyhere bash "$SCRIPT" apply 2>&1)"; has "refuses an account that does not exist" "no account 'nobodyhere'" "$out"
new_host; : >"$W/home/deploy/.ssh/authorized_keys"; out="$(hard apply)"; has "refuses an admin without a public key" "has no public key" "$out"
new_host; echo "deploy docker" >"$S/groups"; out="$(hard apply)"; has "refuses an admin who cannot sudo" "not in the sudo group" "$out"
[[ ! -e "$ETC/ssh/sshd_config.d/00-jobhot-hardening.conf" ]] && ok "no refusal left a file behind" || bad "a refusal left a file behind"

# 4. a full apply on a clean host
new_host
out="$(hard apply)"; rc=$?
eq "apply exits 0" 0 "$rc"; has "and the final check passes" "0 failed" "$out"
conf="$(cat "$ETC/ssh/sshd_config.d/00-jobhot-hardening.conf")"
for want in "PermitRootLogin no" "PasswordAuthentication no" "KbdInteractiveAuthentication no" "AllowUsers deploy" "MaxAuthTries 3"; do has "ssh file has: $want" "$want" "$conf"; done
has "fail2ban jail is enabled" "enabled  = true" "$(cat "$ETC/fail2ban/jail.d/jobhot-sshd.local")"
has "automatic reboot is off" 'Automatic-Reboot "false"' "$(cat "$ETC/apt/apt.conf.d/52jobhot-unattended-upgrades")"
has "daily unattended upgrades are on" 'Unattended-Upgrade "1"' "$(cat "$ETC/apt/apt.conf.d/20auto-upgrades")"
a="$(line_of 'sshd -t')"; b="$(line_of 'systemctl reload')"; [[ -n "$a" && -n "$b" && "$a" -lt "$b" ]] && ok "sshd -t runs before SSH is reloaded" || bad "sshd -t must run before the reload"
a="$(line_of 'ufw limit 22/tcp')"; b="$(line_of 'ufw --force enable')"; [[ -n "$a" && -n "$b" && "$a" -lt "$b" ]] && ok "SSH is allowed in the firewall before the firewall is switched on" || bad "ufw must allow SSH before it is enabled"
eq "the firewall allows exactly SSH, 80, 443/tcp and 443/udp" "22/tcp 80/tcp 443/tcp 443/udp" "$(cut -d' ' -f1 "$S/ufw_rules" | tr '\n' ' ' | sed 's/ $//')"
hasnt "no package was installed that was already there" "apt-get" "$(calls)"

# 5. running it again changes nothing
before="$(find "$ETC" -type f | sort | xargs md5sum)"
out="$(hard apply)"; rc=$?
eq "a second apply exits 0" 0 "$rc"; has "it reports the files as unchanged" "same:  $ETC/ssh/sshd_config.d/00-jobhot-hardening.conf" "$out"
eq "and no file changed" "$before" "$(find "$ETC" -type f | sort | xargs md5sum)"

# 6. missing packages are installed
new_host; echo "ufw" >"$S/pkgs"; hard apply >/dev/null; has "missing packages are installed" "apt-get install -y unattended-upgrades fail2ban" "$(calls)"

# 7. sshd rejects the file: old state back, no reload
new_host; echo 1 >"$S/sshd_t_rc"; out="$(hard apply)"; rc=$?
eq "a configuration sshd rejects stops the run" 1 "$rc"; has "with a clear message" "sshd rejects the new configuration" "$out"
[[ ! -e "$ETC/ssh/sshd_config.d/00-jobhot-hardening.conf" ]] && ok "the rejected file is removed" || bad "the rejected file stayed"
hasnt "SSH was not reloaded" "systemctl reload" "$(calls)"; hasnt "the firewall was not touched" "ufw " "$(calls)"

# 8. something read earlier still wins: refuse before reloading
new_host; out="$(STUB_FORCE_PASSWORD=1 hard apply)"; rc=$?
eq "a setting that something else overrides stops the run" 1 "$rc"; has "and says so" "does not show the hardened values" "$out"
hasnt "SSH was not reloaded" "systemctl reload" "$(calls)"

# 9. the main file does not include sshd_config.d (old releases)
new_host; echo "Port 22" >"$ETC/ssh/sshd_config"; hard apply >/dev/null
eq "an Include line is put at the top of sshd_config" "Include $ETC/ssh/sshd_config.d/*.conf" "$(head -1 "$ETC/ssh/sshd_config")"

# 10. check finds what is wrong on an otherwise hardened host
new_host; hard apply >/dev/null
echo "3306/tcp ALLOW" >>"$S/ufw_rules"; out="$(bash "$SCRIPT" check)"; has "an extra firewall rule fails the check" "FAIL  firewall: other ports are open: 3306/tcp" "$out"
sed -i '/3306/d' "$S/ufw_rules"
printf 'jobhot-prod-proxy-1|0.0.0.0:80->80/tcp, :::80->80/tcp, 0.0.0.0:443->443/tcp, 0.0.0.0:443->443/udp\njobhot-staging-mailpit-1|127.0.0.1:8025->8025/tcp, 1025/tcp\n' >"$S/docker_ps"
out="$(bash "$SCRIPT" check)"; has "80, 443 and a loopback-only port pass the Docker check" "PASS  docker: no container" "$out"
echo 'jobhot-prod-db-1|0.0.0.0:3306->3306/tcp' >>"$S/docker_ps"; out="$(bash "$SCRIPT" check)"; has "a database published to the world fails the check" "jobhot-prod-db-1:3306/tcp" "$out"
sed -i '$d' "$S/docker_ps"
echo 'Unattended-Upgrade::Automatic-Reboot "true";' >>"$ETC/apt/apt.conf.d/52jobhot-unattended-upgrades"; out="$(bash "$SCRIPT" check)"; has "automatic reboot fails the check" "FAIL  updates: Automatic-Reboot is on" "$out"

echo; echo "$PASS passed, $FAIL failed"; [[ $FAIL == 0 ]]
