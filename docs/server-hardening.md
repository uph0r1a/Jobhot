# Server hardening (DEP-12)

What is locked down on the server, in the containers, in CI and in the places tokens live, how to see that it is, and what is deliberately left. The server is a Debian or Ubuntu VPS running the compose stack from `docs/deploy.md`.

**What is proven and what is not.** The scripts' logic is tested against stand-ins (`bash scripts/test-harden-host.sh`, `npx vitest run scripts/hardening.test.mjs`) and the compose file is resolved by the real `docker compose config`. **Nothing here has run on a real server, against the real images, or in CI yet** (no SSH daemon, no firewall, no registry or Docker Hub in the sandbox that wrote it): `TEST.md` (DEP-12) lists what you run once.

## 1. The controls at a glance

| Control (the DEP-12 row) | Where it is enforced | How you see it |
|---|---|---|
| SSH keys only, no root login | `deploy/harden-host.sh apply` writes `/etc/ssh/sshd_config.d/00-jobhot-hardening.conf` | `make harden-check` (reads `sshd -T`, the effective values) |
| Only SSH, 80 and 443 reachable | the same script sets `ufw`; the compose file publishes nothing else | `make harden-check`; and, from another machine, `nmap -Pn <server ip>` shows 22, 80, 443 |
| Unattended security updates | the same script (`unattended-upgrades`) | `make harden-check`; `/var/log/unattended-upgrades/` |
| fail2ban | the same script (the `sshd` jail) | `sudo fail2ban-client status sshd` |
| Non-root containers, no extra privileges, read-only filesystems | `deploy/docker-compose.yml` | `scripts/hardening.test.mjs`; section 3 below to look at a running stack |
| Least-privilege tokens | CI permissions, database accounts, backup key, SSH keys: section 5 | the table in section 5 |
| Image vulnerability scan in CI | `scripts/scan-images.sh`, CI job `image-scan`, weekly `image-scan.yml` | the job in GitHub's Actions tab; `make scan` on a machine with Docker |

## 2. The host

### 2.1 Run it

```bash
cd /opt/jobhot
sudo ADMIN_USER=deploy bash deploy/harden-host.sh apply      # DRY_RUN=1 first if you want to read what it will do
sudo bash deploy/harden-host.sh check                        # or: make harden-check
```

`apply` is safe to repeat: it rewrites only the files it owns (`00-jobhot-hardening.conf`, `jobhot-sshd.local`, `20auto-upgrades`, `52jobhot-unattended-upgrades`) and says `same:` when nothing changed. `check` changes nothing and exits 1 if any line is `FAIL`; run it after every provider-side change, every OS upgrade and when something odd happens.

### 2.2 What it will not let you do to yourself

It refuses unless `ADMIN_USER` exists, is not root, is in the `sudo` group and has a public key in `~/.ssh/authorized_keys`. It opens SSH in the firewall *before* switching the firewall on. It validates the SSH configuration with `sshd -t` and against the effective values from `sshd -T` before reloading, and puts the old file back if either fails. Reloading SSH never drops the session you are in: **keep it open and log in again from a second terminal before you close it.** If you are locked out anyway, use the provider's web console (every VPS provider has one) and delete `/etc/ssh/sshd_config.d/00-jobhot-hardening.conf`, then `systemctl reload ssh`.

### 2.3 What each part does, and the choices in it

- **SSH.** `PermitRootLogin no`, `PasswordAuthentication no`, `KbdInteractiveAuthentication no` (the other way a password gets typed), `PubkeyAuthentication yes`, `MaxAuthTries 3`, `X11Forwarding no`, `AllowAgentForwarding no`, and `AllowUsers deploy`: **only that account can use SSH at all.** To let a second person in, add them to `SSH_ALLOW_USERS="deploy alice"` and run `apply` again (and give them a key). The file is called `00-…` on purpose: sshd uses the *first* value it reads, so this beats the `50-cloud-init.conf` that many cloud images add with `PasswordAuthentication yes`. Port forwarding stays allowed: you need `ssh -L 8025:127.0.0.1:8025` to read staging's Mailpit.
- **Firewall.** `ufw`: deny incoming, allow outgoing, `limit` on the SSH port (a sixth new connection from one address in 30 seconds is refused), allow 80/tcp, 443/tcp and 443/udp (HTTP/3). `check` fails if *any other* rule exists. If you also use the provider's cloud firewall, set the same three ports there: two layers, same list.
- **Docker bypasses ufw.** A port a container publishes is opened through Docker's own firewall rules, which `ufw status` does not show. So `ufw` alone proves nothing about the containers. The protection is that only `proxy` publishes ports (80, 443, 443/udp; `scripts/hardening.test.mjs` fails on any other), and `check` reads `docker ps` and fails on anything else published to all addresses. Never add `ports:` to `db`, `api` or `migrate`; to look at something from your own machine publish it on `127.0.0.1` only (staging's Mailpit does) and use an SSH tunnel.
- **Updates.** `unattended-upgrades` installs the distribution's **security** updates daily. It is set **never to reboot by itself**: the stack restarts on boot, but at a time you did not choose. A kernel update waits: when `ls /var/run/reboot-required` shows the file, reboot in a quiet hour (`sudo reboot`, then the first two lines of `docs/deploy.md` section 11). Two things it does not cover: Docker Engine itself, which comes from Docker's own repository (run `sudo apt update && sudo apt upgrade` monthly, or after a Docker security notice), and the container images (section 4).
- **fail2ban.** The `sshd` jail: 4 failures in 10 minutes ban the address for an hour, reading the systemd journal. It is a second layer behind "no passwords at all": it mostly keeps the log quiet and the CPU free. `sudo fail2ban-client set sshd unbanip <address>` frees yourself.

### 2.4 Not done here, on purpose

- **A different SSH port.** It hides nothing from a port scan and is a source of lock-outs. If you want it anyway, change it in your own file under `sshd_config.d/` before running `apply`: the script reads the port from `sshd -T` and opens that one.
- **Locking the `docker` group.** Anyone in the `docker` group is root on the host (they can start a container that mounts `/`). Keep it to `deploy` alone, and treat the SSH key of `deploy` as the key to the server: a passphrase on it, on one or two machines.
- **Disk encryption, SELinux/AppArmor profiles, auditd, intrusion detection.** Not proportionate for one small VPS holding a job board; revisit with `docs/runbook-breach.md` in hand if the data changes.

## 3. The containers

The same file serves staging and production (`deploy/docker-compose.yml`), so both get this.

| Service | Runs as | Capabilities kept | Root filesystem | Why it is not stricter |
|---|---|---|---|---|
| `api` | the image's non-root user (`USER $APP_UID`, `backend/Dockerfile`) | none | **read-only**; `/tmp` is a tmpfs; writes only to the key-ring and files volumes | |
| `proxy` (Caddy) | root inside the container | `NET_BIND_SERVICE` (ports 80 and 443; Docker's default already allows low ports inside a container, so this is belt and braces) | **read-only**; `/tmp` tmpfs; writes only to the certificate and config volumes | Non-root Caddy is possible but the certificate volume would have to be owned by it first, and a named volume takes the ownership from the image, so it needs an extra start-up step that cannot be tested here. With every other capability dropped and no new privileges, root in this container can do little. |
| `db` (MariaDB) | starts as root, then the official entrypoint drops to the `mysql` user | `CHOWN DAC_OVERRIDE FOWNER SETGID SETUID`: exactly what that entrypoint needs | writable (the data directory is a volume; the rest is not worth a tmpfs list that breaks on an image update) | Running the image as the `mysql` user from the start works only on a volume it already owns; the entrypoint route is the supported one. |
| `migrate` (one-shot) | root | `DAC_READ_SEARCH` (read the mounted scripts, whatever mode the checkout gave them) | **read-only**; `/tmp` tmpfs | It exists for seconds per deploy. |
| `mailpit` (staging only) | the image's default | none | **read-only** | |

Everything also gets `no-new-privileges`, a process limit (`pids_limit`, 512 for the database, 256 for the rest: a fork bomb in one container does not take the host), rotated logs (`10m` × 3 files, so a chatty container cannot fill the disk), and the memory and CPU limits it already had. `DOTNET_EnableDiagnostics=0` stops the API from opening a diagnostics socket nobody uses. The API reaches the database as an account with `SELECT, INSERT, UPDATE, DELETE` only (`DEP-06`).

To see it on a running stack:

```bash
docker inspect jobhot-prod-api-1 --format '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}}'   # true [ALL] [no-new-privileges:true]
docker compose -p jobhot-prod exec api id -u            # not 0
docker compose -p jobhot-prod exec api sh -c 'touch /app/x'   # must fail: read-only file system
```

**If a service will not start after this change** (the first deploy to staging is where you find out: `make logs ENV=staging SERVICE=<name>`): a `read-only file system` error names the path; give that path a `tmpfs:` entry on that service (do not drop `read_only` for the whole service), and a `permission denied` or `operation not permitted` on a root-run service points at a missing capability: add that one name to its `cap_add`. Record what you changed in `TEST.md` (DEP-12), and update `scripts/hardening.test.mjs` to match.

## 4. Image scanning

`scripts/scan-images.sh` builds the web, API and proxy images, pulls `mariadb:10.11`, saves each to a tarball and scans it with Trivy, failing on any HIGH or CRITICAL finding **that has a fix available**. CI runs it on every pull request and push (job `image-scan`) and **weekly** (`.github/workflows/image-scan.yml`), because a CVE is published against an image you already shipped without any commit of yours. Dependabot (`.github/dependabot.yml`) opens a pull request when a base image (`node`, `caddy`, `dotnet/sdk`, `dotnet/aspnet`) has a newer tag, and that pull request is scanned like any other.

- **A red scan** usually means: rebuild on a newer base image (merge the Dependabot pull request, or bump the tag in the Dockerfile). If there is no fix yet, or the finding cannot be reached in this app, add a reviewed exception to `.trivyignore`: `CVE-… exp:<date within three months>`, with a comment saying why and who looked. Trivy stops honouring it on the date, so the decision comes back.
- **Why a container and not the Trivy GitHub Action.** In March 2026 the action's tags were force-pushed to malicious commits, and Trivy releases 0.69.4 to 0.69.6 were malicious (GHSA-69fq-xp46-6x23). The scan runs the Trivy image at **0.69.3**, the version that advisory lists as clean, over tarballs only (no Docker socket), and `scripts/hardening.test.mjs` fails on `:latest`, an untagged name, the three bad versions and any `uses: aquasecurity/…`. **Do once:** replace the tag by its digest (`docker buildx imagetools inspect ghcr.io/aquasecurity/trivy:0.69.3`, then `…trivy@sha256:<digest>`), so even a re-pushed tag cannot change what runs.
- **What it does not cover:** the host's own packages (section 2.3, updates), the .NET and npm packages (`dotnet list package --vulnerable` and `npm audit`, the dependency gates of `GO-02`), and secrets (`scripts/secret-scan.sh`, the `secrets` job).

## 5. Tokens and credentials: who holds what

Least privilege means each secret can do one job and is stored in one place. Every row is real today unless it says "later".

| Credential | What it can do | Kept in | Narrowest practical scope, and what is done |
|---|---|---|---|
| CI's `GITHUB_TOKEN` | reads the repository | GitHub, per run | `permissions: contents: read` in both workflows; every checkout has `persist-credentials: false`, so the token is not left in `.git/config` for later steps. Checked by `scripts/hardening.test.mjs`. A job that needs more (pushing images, `DEP-08`) gets `packages: write` on **that job only**. |
| The `deploy` SSH key (your laptop) | root on the server (through sudo and the docker group) | your machine | The most powerful secret here. One account, a passphrase, a key per machine you use, remove a lost laptop's line from `authorized_keys`. **Never put it in CI:** if CI deploys later, give it its own key whose `authorized_keys` line says `command="/opt/jobhot/deploy/ops.sh …",restrict`, not a login. |
| Registry token for pulling images (server) | reads images | server, `docker login` | None if the images are public; otherwise a token with the **read-only** package scope only. Never the one used to push. |
| Registry token for pushing (`DEP-08`, later) | writes images | GitHub Actions, that job only | `packages: write` for the push job; nothing else. |
| `MARIADB_ROOT_PASSWORD` | everything in the database | `deploy/<env>.env` (mode 600); `db` and `migrate` only | The API never gets it (`scripts/compose-files.test.mjs`). Rotate: `docs/configuration.md`. |
| The API's database account | `SELECT, INSERT, UPDATE, DELETE` on `jobhot` | `deploy/<env>.env`; `api` and `migrate` | Already narrowed (`DEP-06`); `migrate` reads the grants back and stops the deploy if they differ. |
| `Security__HashKey`, the key ring volume, `ForwardedHeaders__OriginSecret` | forge reset codes, sign-in tokens, trusted-proxy headers | `deploy/<env>.env`, the `api-keys` volume | Different per environment; rotation table in `docs/configuration.md`. |
| Mail password (Gmail app password, until a domain exists) | sends mail **as that account** | `deploy/<env>.env` | An app password cannot be narrowed further, so the narrowing is the account: one made only for JobHot, nothing else in it, 2-step verification on (`docs/domain-dns-tls-mail.md` 4.5). Staging never has the real one: Mailpit takes the mail. |
| Backup encryption | **only the public key** is on the server | `/etc/jobhot/backup.env`; private key on your machine | The server can write backups but not read them back. |
| Backup upload credential | writes (and, if the provider allows it, **only** writes) to one bucket or folder | `/etc/jobhot/backup.env` (mode 600) | Create it as write-only to the backup location, not as your account's key; delete or overwrite rights are what ransomware would use. `docs/runbook-backup.md`. |
| `ORIGIN_SECRET`, `API_ORIGIN` (Vercel, if it stays) | prove the request came through your Vercel project | Vercel project settings, per scope | Preview scope points at staging only (`docs/vercel-api-proxy.md`). |
| All `deploy/*.env` files | all of the above | the server | Owned by `deploy`, mode 600 (`ops.sh` refuses otherwise), never in git (`.gitignore`, `scripts/secret-scan.sh`). |

A token that has ever been pasted into a chat, a ticket, a commit or a zip is leaked: rotate it (`docs/configuration.md`, and `docs/runbook-breach.md` if anyone could have used it).

## 6. After you change something here

1. `bash scripts/test-harden-host.sh` and `npx vitest run scripts/hardening.test.mjs scripts/compose-files.test.mjs` pass.
2. On staging: `make deploy ENV=staging TAG=<tag>`, all services healthy, the smoke test passes (section 3 above says what to do when one will not start).
3. On the server: `make harden-check` prints `0 failed`.
