# Deploying JobHot (DEP-13)

This guide takes you from an empty server to a running, backed-up site, and then covers the jobs you will do again and again: **deploy a release, roll it back, rotate a secret, restore a backup, and check that a release is healthy.** It assumes you can use a terminal and an SSH client. It does not assume you have seen this project before.

## 0. Read this first

**What is proven and what is not.** Everything below is written from the repository's scripts, compose files and runbooks, and the scripts' own tests pass. But **nothing here has been run on a real server yet**: the two Docker images have never been built (`DEP-19`, `DEP-20`), the compose stack has only been driven with stand-in services, and no domain exists. So expect to fix small things on the first real run, and when you do, change this guide. Steps that depend on something unverified say so.

**Two decisions are still open and block going live, not building** (`docs/decisions/ADR-frontend-host.md`):

1. **The domain name and the VPS provider** (`DEP-11`, `DEP-21`). You can do sections 3 to 6 with the server's IP address and no domain; you cannot go public without one.
2. **Whether an individual may run a job board in Vietnam** (`NEW-145`): a lawyer's question. Settle it before spending money on a domain and a server.

**Conventions used below**

| Written as | Means |
|---|---|
| `jobhot.example` | your domain. Replace it everywhere. |
| `203.0.113.10` | your server's IPv4 address. |
| `<tag>` | an image tag, for example `2026-12-16-1` or a git commit. One tag names one pair of images (API and web). |
| `$` prompt | a command you type on the **server**, as the user `deploy` (section 3.3), in `/opt/jobhot`, unless it says "on your own machine". |

## 1. What you are deploying

One server runs four containers with Docker Compose. Everything is on one domain, so there is no CORS to configure.

```
   internet ── 80/443 ──► proxy   Caddy: certificate, headers, the built front end, routes /api/* to the API
                             │
                             ▼
                            api    ASP.NET Core (port 8080, not published)
                             │
                             ▼
                            db     MariaDB 10.11 (not published)

   migrate   one-shot container that runs before the API on every deploy:
             builds the schema on an empty database, applies backend/db/*.sql, narrows the API's database account
```

Facts that matter later:

- **Only the proxy publishes ports** (80, 443). The API and the database are reachable from the other containers only.
- **Four named volumes hold state:** `db-data` (the database), `api-files` (uploaded CVs and avatars), `api-keys` (the key ring that signs everyone's login tokens) and `caddy-data` (certificates). `docker compose down` keeps them; `down -v` **deletes them**. Never run `down -v` on production.
- **Two environments, never mixed:** `prod` and `staging` are two compose projects (`jobhot-prod`, `jobhot-staging`) with their own env file (`deploy/prod.env`, `deploy/staging.env`), volumes and secrets. Staging has fake mail (section 12).
- **A release is an image tag.** `deploy/ops.sh` (run through `make`) pulls that tag, starts the stack, waits for every health check, smoke-tests the site, and **puts the previous tag back by itself if anything fails**. The history of releases is in `deploy/.state/<env>.releases`.
- **Database changes only go forward.** A rollback changes the code, never the data. See sections 8 and 10.

## 2. What you need before you start

| Need | Notes |
|---|---|
| A **VPS** with root (KVM), 2 vCPU, 4 GB RAM, 40 GB or more disk, a fixed IPv4 address, **a data centre in Vietnam**, outbound port 587 open | The ADR has the checklist and reasons. Ubuntu LTS is assumed below. |
| A **domain** you control | Needed for the certificate. Not needed for a first run (section 6.1). |
| A **mail sender** | Start with a Gmail account made only for JobHot (`docs/domain-dns-tls-mail.md` 4.5). Limits: about 500 recipients a day, and the sender shows as Gmail. |
| **Storage at a different provider** for backups | An S3-compatible bucket or an SSH storage box. Not the same provider as the server. |
| **Your own computer** with this repository, `gpg`, `node` 22 and a terminal | Used for the backup key (section 10) and for checking DNS. |
| **A registry account** (optional) | Only if you build images on your own computer. Section 5 has both ways. |
| The **operator's details**: name, postal address, privacy e-mail address | Printed on `/privacy` and `/terms`. The production build refuses to run without them. |

## 3. First-time server setup

### 3.1 Create the server

Create the VPS (Ubuntu LTS, your SSH public key added at creation if the provider offers it) and note its IPv4 address. Log in as root once: `ssh root@203.0.113.10`.

### 3.2 DNS records

At your registrar or DNS host, create:

| Name | Type | Value | Note |
|---|---|---|---|
| `jobhot.example` | `A` | `203.0.113.10` | Must exist **before** Caddy first starts, or the certificate request fails and is rate-limited. |
| `jobhot.example` | `AAAA` | the server's IPv6 | Only if the server really has a working IPv6 address with ports 80/443 open. When unsure, leave it out. |
| `www.jobhot.example` | `CNAME` | `jobhot.example.` | Optional. If you use it, the site address in the env file must list it too. |
| `jobhot.example` | `CAA` | `0 issue "letsencrypt.org"` | Optional protection. |
| SPF, DKIM, DMARC | `TXT` | from your mail provider | **Not needed with the Gmail starter sender.** Needed with a mail provider of your own: `docs/domain-dns-tls-mail.md` section 4. |

Check what the world sees (on your own machine, from the repository folder):

```bash
node scripts/domain-check.ts --domain jobhot.example --expect-ip 203.0.113.10 --skip-http
```

`PASS` on the address checks means you can go on. DNS changes spread at the speed of the old TTL; lower it to 300 seconds while you set up.

### 3.3 Create the everyday account

Do not work as root. Create a normal user with sudo and your key, and prove it works **before** anything is locked down:

```bash
# as root, once
adduser deploy                              # a normal user for everyday work
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/ && chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
```

In a **second terminal**, check that `ssh deploy@203.0.113.10` works and that `sudo -v` works. The hardening itself (SSH keys only, no root login, firewall, automatic security updates, fail2ban) is one idempotent script that lives in the repository, so it runs in section 3.6, once the code is on the server. Until then the server is as open as the provider made it: do not skip 3.6, and do not put real data on it before it.

### 3.4 Install Docker and the tools

```bash
# as deploy
sudo apt -y install ca-certificates curl git make gnupg
curl -fsSL https://get.docker.com | sudo sh        # or follow docs.docker.com/engine/install/ubuntu
sudo usermod -aG docker deploy                     # log out and in again afterwards
docker compose version                             # must print a version (the compose plugin)
```

### 3.5 Put the code on the server

```bash
sudo install -d -o deploy -g deploy /opt/jobhot
git clone <your repository URL> /opt/jobhot        # or copy the unzipped project there (rsync, scp)
cd /opt/jobhot
```

The server needs the whole checkout: `deploy/` (compose files, `ops.sh`, the Caddyfile), `backend/db/` (the database patches the `migrate` step applies) and `scripts/` (the smoke test, backups).

### 3.6 Harden the server

```bash
cd /opt/jobhot
sudo ADMIN_USER=deploy bash deploy/harden-host.sh apply
```

It refuses to start unless `deploy` exists, can use sudo and has a key in `~/.ssh/authorized_keys`, so it cannot lock you out. It turns off root login and password login, lets only `deploy` use SSH, switches on the firewall (SSH, 80 and 443 only), unattended security updates and fail2ban, then checks the result and prints `0 failed`. Keep your current session open and log in again from a second terminal as `deploy` before you close it. After Docker is up (section 6) run `make harden-check` again: it also proves no container is published to the world except on 80 and 443. What each control does, what it cannot do (the kernel needs a reboot you schedule) and the token inventory are in `docs/server-hardening.md`.

## 4. Configure: the environment file

All settings for one environment live in one file that is **never committed** and **readable only by you**: `deploy/prod.env`. `deploy/ops.sh` refuses to run if it is readable by anyone else. `.env.example` lists every setting; `docs/configuration.md` explains each one.

Create it with fresh random secrets (one command; read it afterwards and fix the mail lines):

```bash
umask 077
DBPASS="$(openssl rand -hex 24)"
cat > deploy/prod.env <<EOF
SITE_ADDRESS=jobhot.example
MARIADB_ROOT_PASSWORD=$(openssl rand -hex 24)
MARIADB_USER=jobhot_app
MARIADB_PASSWORD=$DBPASS
ConnectionStrings__JobHot=Server=db;Port=3306;Database=jobhot;User ID=jobhot_app;Password=$DBPASS
Security__HashKey=$(openssl rand -base64 32)
Email__Smtp__Host=smtp.gmail.com
Email__Smtp__Port=587
Email__Smtp__EnableSsl=true
Email__Smtp__User=jobhot.sender@gmail.com
Email__Smtp__Password=REPLACE-WITH-THE-16-CHARACTER-APP-PASSWORD
Email__Smtp__FromAddress=jobhot.sender@gmail.com
Email__Smtp__FromName=JobHot
Email__Smtp__SiteUrl=https://jobhot.example
EOF
chmod 600 deploy/prod.env && ls -l deploy/prod.env      # expect -rw------- ... deploy deploy
nano deploy/prod.env                                     # set the mail user and password, and the domain
```

What each line is:

| Setting | Meaning |
|---|---|
| `SITE_ADDRESS` | The domain Caddy gets a certificate for. For a first run without a domain use `:80` (plain http, no certificate). |
| `MARIADB_ROOT_PASSWORD` | The database's administrator. Only the `db` and `migrate` containers see it. The API never does. |
| `MARIADB_USER`, `MARIADB_PASSWORD` | The API's own database account. The `migrate` step creates it and leaves it with `SELECT, INSERT, UPDATE, DELETE` on the one database and nothing else. |
| `ConnectionStrings__JobHot` | How the API connects. User and password **must match** the two lines above. |
| `Security__HashKey` | Keys the hashing of password-reset codes. Base64 of 32 random bytes. |
| `Email__Smtp__*` | Outgoing mail. `SiteUrl` is the base of every link in a mail and must be `https` and a real name (not `example.com`). With a Gmail sender use the account's **app password**, not its login password. |

Rules that save an afternoon:

- A `$` inside a value must be written `$$`. The commands above use hex and base64, which never contain one.
- The API **refuses to start** on a missing or placeholder value and lists every problem at once, without printing values. The placeholder `REPLACE-WITH-...` above is deliberate: it makes a forgotten line fail loudly instead of silently.
- Never copy a production value into staging. Never put a secret in a `VITE_*` setting: those go into the public browser bundle.
- Optional lines (leave out at first): `HSTS_VALUE` (section 6.4), `CSP_REPORT_ONLY` (6.3), `JOBHOT_REGISTRY` (section 5), `NET_SUBNET` (only if you run a second project on the same host).

Also keep a copy of this file **in your password manager**, not on the server only: if the server is lost, the database cannot be reopened without `MARIADB_ROOT_PASSWORD`, and the backups do not contain it.

## 5. Build the images

A release is two images with the **same tag**: `jobhot-api` and `jobhot-web` (Caddy plus the built front end). Choose a tag that never repeats, for example the date and a counter, or the git commit:

```bash
TAG="$(git rev-parse --short=12 HEAD)"; echo "$TAG"
```

### 5.1 Build the web image

```bash
docker build -t jobhot-web:$TAG \
  --build-arg DEPLOY_ENV=production \
  --build-arg VITE_OPERATOR_NAME="Nguyen Van A" \
  --build-arg VITE_OPERATOR_ADDRESS="1 Le Loi, Ha Noi, Viet Nam" \
  --build-arg VITE_PRIVACY_EMAIL=privacy@jobhot.example .
```

`DEPLOY_ENV=production` turns on a guard: the build **stops** if any of the three operator values is missing, so the live `/privacy` and `/terms` can never say "[chưa được cấu hình]". These three values are printed on public pages, so they are safe to pass as build arguments. **Do not pass anything secret to a build.**

To sell employer plans, also pass `--build-arg VITE_BILLING=true` and set the three `Billing__*` values for the API. For Google sign-in pass `--build-arg VITE_SOCIAL_PROVIDERS=google` and see `docs/sign-in.md`; install the daily maintenance timer as in `docs/maintenance.md`. (The web image has never been built yet: `DEP-19`.)

(Never built in the sandbox that wrote it, so no size is recorded yet: `DEP-19`. The first build failed because `src` imports two stylesheets from `docs/design/` that the build context did not carry (`DEP-02`, fixed 2026-12-20). Once the `Web image` job is green, take the size from the `Web image` section of the CI run summary (or `>> image size:` in the log) and write it here. What to expect: the Caddy base image plus about 1.4 MB of built app in 62 files; `scripts/smoke-web-image.sh` fails above 120 MB, a loose guard against Node slipping into the image, to be tightened to the measured figure.)

### 5.2 Build the API image

```bash
docker build -f backend/Dockerfile -t jobhot-api:$TAG backend
```

(Never built yet either: `DEP-20`. The runtime tag was corrected to `10.0.0-alpine3.22` on 2026-12-19 (`DEP-01`), but no build has run: take the image size from the `API image` section of the CI run summary and write it here.)

### 5.3 Get the images to the server

Pick one:

- **A. Build on the server (simplest, no registry).** You just did. Leave `JOBHOT_REGISTRY` unset and deploy with `NO_PULL=1` (section 6.2). A 2 vCPU / 4 GB server can build both images, slowly. This is fine for the first weeks.
- **B. Build on your own machine and push to a registry** (faster, and the tag you tested is exactly the tag you deploy). Tag and push both images, for example with GitHub's registry:

  ```bash
  docker tag jobhot-api:$TAG ghcr.io/<owner>/jobhot-api:$TAG && docker push ghcr.io/<owner>/jobhot-api:$TAG
  docker tag jobhot-web:$TAG ghcr.io/<owner>/jobhot-web:$TAG && docker push ghcr.io/<owner>/jobhot-web:$TAG
  ```

  On the server run `docker login ghcr.io` with a token that can only **read** packages, and add `JOBHOT_REGISTRY=ghcr.io/<owner>/` (with the trailing slash) to `deploy/prod.env`. Deploys then pull the tag.

There is no automatic build and push yet (`DEP-08`). Until there is, building is a manual step before every release.

## 6. The first deploy

### 6.1 Without a domain first (recommended)

Prove the stack works before the domain and certificate are in the way. In `deploy/prod.env` set `SITE_ADDRESS=:80` and leave `HSTS_VALUE` out. Port 80 serves plain http, so **do not put real data in this**. Then:

```bash
make deploy ENV=prod TAG=$TAG CONFIRM=prod SMOKE_URL=http://203.0.113.10 NO_PULL=1      # NO_PULL=1 only for option 5.3-A
```

Production needs the tag **named** (a deploy never guesses) and a deliberate `CONFIRM=prod`. What happens, in order:

1. `ops.sh` checks the env file exists and is mode 600.
2. `docker compose up -d --wait`: `db` starts; the `migrate` container builds the schema on the empty database, applies every file in `backend/db/`, and narrows the API's database account; the `api` starts and must become healthy (`/health/ready`: the database must answer); the `proxy` starts.
3. `ops.sh` asks `/health/ready` again from inside the API container, then runs the public smoke test on `SMOKE_URL`: the app shell at `/`, a deep link, security headers, the job list at `/api/v1/jobs`.
4. All good: the tag is written to `deploy/.state/prod.releases`. Any failure: the previous tag is put back by itself (on the very first deploy there is none, so the script stops and tells you to read the logs).

If it fails, read why: `make logs ENV=prod SERVICE=api` (or `migrate`, `db`, `proxy`). Section 13 lists the usual causes.

### 6.2 Open the site and create the first administrator

Open `http://203.0.113.10/`: the front page loads and the job list is empty. Production starts with **no accounts at all**; the demo accounts in `backend/db/seed/jobhot.sql` are never loaded. Create the first administrator from the command line (it prints a generated password once; copy it into your password manager at once):

```bash
cd /opt/jobhot
dcp() { JOBHOT_TAG="${JOBHOT_TAG:-$(awk 'NF {t = $3} END {print t}' deploy/.state/prod.releases)}" docker compose -p jobhot-prod --env-file deploy/prod.env -f deploy/docker-compose.yml "$@"; }
dcp exec api dotnet JobHot.Api.dll admin create --email you@yourdomain.com --name "Your Name"
```

`dcp` is a small helper for the rest of this guide: it runs `docker compose` against the production project and fills in the current tag (compose needs it to read the file even for `exec`). Put the line in `~/.bashrc` on the server if you like.

Sign in at `/login` with that address and password. **There is no "change password" screen yet** (`NEW-139`): the only way to replace the generated password is "Quên mật khẩu", which needs working mail. So check mail now: request a reset for the admin address and make sure the code arrives. If it does not, fix the `Email__Smtp__*` lines and redeploy (section 7) before going on.

### 6.3 Check there are no test accounts

Run the two checks the go-live gate asks for. The first must print nothing, the second must print a number of 1 or more:

```bash
node scripts/production-schema.ts test-user-query | dcp exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -B jobhot'
echo "select count(*) from users where role = 'admin' and status = 'active'" | dcp exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -B jobhot'
```

(This is `scripts/check-no-test-users.sh` by hand, because the database has no port and the script needs a client on the host. Needs Node on the server, or run the first command on your own machine and paste its output into the second.)

### 6.4 Go to the real domain

1. Make the DNS records of section 3.2 and wait until `node scripts/domain-check.ts --domain jobhot.example --expect-ip 203.0.113.10 --skip-http` passes.
2. Set `SITE_ADDRESS=jobhot.example` in `deploy/prod.env`. For the first time under a real certificate set `CSP_REPORT_ONLY=1` too (browsers then report policy violations in the console and block nothing).
3. Redeploy the same tag: `make deploy ENV=prod TAG=$TAG CONFIRM=prod NO_PULL=1`. Caddy gets the certificate on its first start. **Do not restart it repeatedly while the domain does not resolve**: the certificate authority rate-limits failed attempts (`docs/domain-dns-tls-mail.md` section 3 has a staging-certificate trick for the first try).
4. Open `https://jobhot.example/` with the browser console open: front page, a job, login, contact page, an employer dashboard. If nothing is reported, remove `CSP_REPORT_ONLY` from the file and redeploy.
5. Run the full check from your machine: `node scripts/domain-check.ts --domain jobhot.example --expect-ip 203.0.113.10` (and `--dkim-selector <selector>` if you use your own mail domain). Then the external scans of `docs/runbook-go-05.md` (SSL Labs, securityheaders.com).
6. **HSTS last, in steps.** It cannot be undone for a browser until its time runs out, so it stays off until https is proven. Set `HSTS_VALUE=max-age=300`, redeploy, wait a day; then `86400`, a week; `2592000`, a month; `31536000`, steady. Details and the back-out: `docs/domain-dns-tls-mail.md` section 5.

### 6.5 Switch on backups before anyone uses the site

An untested backup is not a backup. Follow `docs/runbook-backup.md` end to end: the key pair (on your own machine), the storage, `/etc/jobhot/backup.env`, the nightly systemd timer, a forced failure that really alerts you, and the **restore drill**. Do not announce the site until the drill has passed once.

Then schedule the data-retention job the privacy policy promises (old reset requests, legacy one-time codes and IP addresses are cleared). Weekly, from `cron` on the server (`crontab -e` as `deploy`):

```
17 3 * * 0  cd /opt/jobhot && JOBHOT_TAG=$(awk 'NF {t = $3} END {print t}' deploy/.state/prod.releases) docker compose -p jobhot-prod --env-file deploy/prod.env -f deploy/docker-compose.yml exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot jobhot' < backend/db/maintenance/retention.sql >> /var/log/jobhot-retention.log 2>&1
```

(`scripts/retention.sh` does the same with a client on the host. Create the log file first: `sudo install -o deploy -g deploy /dev/null /var/log/jobhot-retention.log`.)

### 6.6 Switch on monitoring before anyone uses the site

An external uptime check on `https://<domain>/healthz`, and the server-side monitor with a tested alert path (`make monitor-test` must put a message on your phone). Ten minutes each; the steps, the drill that proves it, and what every alert means are in `docs/monitoring.md` sections 2 to 4. An error tracker that groups errors and names the release is optional: `docs/error-tracking.md`. Without this you learn the site is down from a visitor.

### 6.7 Go-live gate

Before the first real visitor, tick every box in `docs/runbook-release.md` ("Before production") and `docs/runbook-go-05.md` ("Done when"): the breach runbook filled in, a lawyer's review of the privacy and terms text, real operator details, the rehearsal passed, DNS, headers, mail authentication and rate limits checked on the real domain, `make harden-check` on the server printing `0 failed` (section 3.6), and the monitoring drill of `docs/monitoring.md` section 3 passed (stop the API, get the alert, start it, get the recovery).

## 7. Deploying a release (every time)

**Automatic, once it is set up (`DEP-08`, `docs/runbook-cicd.md`):** a merge to `main` builds the images, pushes them to GHCR tagged with the commit SHA, deploys them to staging by itself and to production after the `production` environment is approved in GitHub; `Rollback` in the Actions tab (or `gh workflow run rollback.yml -f environment=production`) puts the previous release back. Take a backup before approving a production deploy that carries a database migration. The manual commands below are what that pipeline runs on the server, and what you use before the pipeline exists or when GitHub is down.

**Before:** the change is merged and its checks passed (`make check`), you have a new `<tag>` and both images exist (section 5), and it has run on **staging** (section 12). Production deploys the tag staging already ran, never "whatever is newest".

```bash
cd /opt/jobhot && git pull                                   # the compose files, scripts and database patches come from the checkout
sudo bash scripts/backup-offsite.sh                          # a fresh backup first: migrations cannot be undone
make deploy ENV=prod TAG=<tag> CONFIRM=prod                  # add NO_PULL=1 if the images were built on this server
```

What you will see and what it means:

| Output | Meaning |
|---|---|
| `>> pulling the images for <tag>` | Skipped with `NO_PULL=1`. A failed pull stops the deploy and **leaves the running stack untouched**. |
| `>> starting jobhot-prod at <tag>` | `up -d --wait`: migrate, api and proxy are started and waited for. |
| `>> /health/ready answers inside the api container` | The API is up and the database answers. |
| `smoke ok: ...` lines, then `smoke: all enabled checks passed` | The public site works. |
| `>> deployed <tag> to prod (it was <old>; 'make rollback ENV=prod' goes back to it)` | Done. |
| `ops: <tag> failed its check after the start; the stack is back on <old>` | The smoke test failed and the previous tag was restored automatically. Read the logs, fix, deploy a new tag. |
| `...and going back to <old> failed too: the site may be down` | Both failed. Go to section 13 now. |

Changing only the env file (a rotated secret, `HSTS_VALUE`) is the same command with the **current** tag: compose recreates the containers whose settings changed.

## 8. Rolling back

**Patch `010` (MIG-08) cannot be rolled back.** It drops columns that an API image built before it still reads. Back up before the first deploy that contains it (section 10); to go back past it, restore that backup and then deploy the old tag.

```bash
make rollback ENV=prod CONFIRM=prod                # back to the release before the current one (see: cat deploy/.state/prod.releases)
make rollback ENV=prod TAG=<older tag> CONFIRM=prod   # or to a named one
```

It starts that tag, runs the same health and smoke checks, and records `rollback <tag>`. Keep the following in mind, because a rollback is not an undo button:

- **The database is not rolled back.** Migrations only go forward. Usually the old code still works on the newer schema, because patches only add and are safe to run twice. If a patch of the bad release changed something the old code cannot read, restore the backup you took before the deploy (section 10) instead. That loses everything written since the backup.
- A rollback to an image tag needs that image: with a registry it is pulled; with `NO_PULL=1` it must still exist on the server (`docker images jobhot-api`). Do not delete old images in the first weeks.
- If the stack is down and nothing else works: `make deploy ENV=prod TAG=<last good tag> CONFIRM=prod`.

## 9. Rotating a secret

Treat any value that ever appeared in a commit, an uploaded archive, a chat or a ticket as leaked, and rotate it. Always: generate the new value, change it, redeploy, **check**, and only then retire the old one. Run these on the server in `/opt/jobhot`. "Redeploy" means section 7's command with the **current** tag.

| Secret | Effect on users | Steps |
|---|---|---|
| **API database password** | none | Put the new value in **both** `MARIADB_PASSWORD` and the `Password=` part of `ConnectionStrings__JobHot` in `deploy/prod.env`. Redeploy: the `migrate` step sets the account's password before the new API starts. |
| **Database root password** | none | The database only reads `MARIADB_ROOT_PASSWORD` the first time it creates its volume, so changing the file alone **breaks the next deploy**. Change it inside the database first (use a hex password, `openssl rand -hex 24`, so it has no quote characters): list the root accounts with the first command, then run an `ALTER USER` for **each** row it printed. Only then put the new value in the env file and redeploy. Update your password-manager copy.<br>`dcp exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot' <<'SQL'`<br>`SELECT User, Host FROM mysql.user WHERE User = 'root';`<br>`SQL`<br>and per row: `ALTER USER 'root'@'<host>' IDENTIFIED BY '<new>';` through the same command. |
| **`Security__HashKey`** | people with a pending password-reset code must ask again | `openssl rand -base64 32`, edit the file, redeploy. Do it outside busy hours. |
| **Mail password** (`Email__Smtp__Password`) | none | Create the new app password at the provider, edit the file, redeploy, send a test reset mail, **then** revoke the old one. |
| **Key ring** (volume `api-keys`) | **everyone is signed out** | Normally leave it alone: ASP.NET rotates keys itself. After a suspected leak only: `dcp stop api`, then `docker run --rm -v jobhot-prod_api-keys:/k alpine sh -c 'mkdir -p /k/old && mv /k/*.xml /k/old/'`, redeploy (the API creates a fresh ring), tell users to sign in again, and delete `/k/old` later. |
| **Backup key** (gpg) | none | New key pair on your own machine, replace `/etc/jobhot/backup-public.asc`, run one backup. **Keep the old private key**: it is the only way to open the older bundles. |
| **Registry token, SSH keys, registrar and DNS logins** | none | Create the new one, test it, delete the old one. When the domain, its DNS host or the registrar account changes hands, also rotate the mail credential. |

After **any** rotation: `make logs ENV=prod SERVICE=api` shows a clean start, sign in once, and request one password reset (it proves the hash key and the mail settings together). The longer table, with the reasons, is in `docs/configuration.md`.

## 10. Backups and restoring

Backups run every night at 02:30 UTC as one **encrypted bundle**: the database dump, the uploaded files and a manifest with checksums, copied to storage at another provider. The set-up and the restore **drill** are in `docs/runbook-backup.md`. The short version of what you need to know:

- **Take one by hand** before a risky change: `sudo bash scripts/backup-offsite.sh` (it prints the bundle's path; check your storage actually received it).
- **Is it running?** `systemctl list-timers jobhot-backup.timer` shows the next run; `journalctl -u jobhot-backup -n 50` the last one; the dead-man's-switch service you chose (healthchecks.io or similar) alerts you when a night is missed.
- **A restore replaces the whole database and the uploaded files with the bundle's.** Everything written after that backup is lost. Decide that deliberately, and tell users.

### 10.1 Restoring on production

You need the **private** gpg key (section 6.5), the bundle, and a quiet moment.

```bash
# 1. get the bundle from the OFF-SERVER storage, onto the server (never trust only the server's own copy)
rclone copy remote:jobhot-backups/jobhot-<stamp>.tar.gpg /tmp/restore/        # (and its .sha256 file)
# 2. check it without touching anything (needs the private key in your gpg keyring)
bash scripts/restore-offsite.sh --verify-only /tmp/restore/jobhot-<stamp>.tar.gpg
# 3. stop the API so nothing writes while the database is replaced
dcp stop api proxy
# 4. restore the database and the files (as root: the volume's folder belongs to root; the gpg key stays in deploy's keyring)
FILES=$(docker volume inspect jobhot-prod_api-files --format '{{ .Mountpoint }}')
sudo env GNUPGHOME=/home/deploy/.gnupg \
  DB_EXEC="env JOBHOT_TAG=restore docker compose -p jobhot-prod --env-file /opt/jobhot/deploy/prod.env -f /opt/jobhot/deploy/docker-compose.yml exec -T db" \
  CONFIRM=jobhot RESTORE_FILES_DIR="$FILES" RESTORE_FILES_FORCE=1 \
  bash scripts/restore-offsite.sh /tmp/restore/jobhot-<stamp>.tar.gpg
# 5. bring everything back and check it
make deploy ENV=prod TAG=<the current tag> CONFIRM=prod NO_PULL=1
```

`RESTORE_FILES_FORCE=1` is needed because the files folder is not empty on a live server: the bundle's files are unpacked over it, and files uploaded after the backup stay behind as unreferenced leftovers (harmless). Without it the script refuses a non-empty folder. The script restores the database first and the files second.

The restore script first takes a **safety copy** of the current database (tagged `pre-restore`, never pruned) and prints its path, then replaces the database and prints the row count of every table. If it stops part-way, it names the safety copy. After step 5 sign in, open a CV and an avatar that were uploaded before the backup, and run the checks of section 6.3 again (a restore can bring back old accounts).

**A restore is rehearsed, not improvised.** Do the drill of `docs/runbook-backup.md` section 5 on a scratch copy, on your own machine, before you ever need it, and again after any change of server, storage, key or file path, and at least every quarter. `scripts/restore-offsite.sh` needs the private key where it runs: copy it to the server only for the moment of a real restore and remove it afterwards.

## 11. What to check after every release

Do this the same day. The automatic smoke test covers the first four lines; the rest is what only a person sees.

- [ ] The deploy finished with `deployed <tag>` and `cat deploy/.state/prod.releases` ends with that tag.
- [ ] `dcp ps` shows `proxy`, `api` and `db` as `healthy` (and `migrate` as `exited (0)`).
- [ ] `make logs ENV=prod SERVICE=api TAIL=200` has no `fail:`, `crit:` or `command denied` lines (a denied command means the API's database account lacks a right: `docs/configuration.md`, "The API's database account").
- [ ] `https://jobhot.example/` loads; a job page loads; **refresh on a job page** (a deep link) still loads.
- [ ] Sign in as a normal user and as the administrator. Save a job, open "Saved". Upload a CV or avatar and open it again.
- [ ] Request a password reset for your own address and see the mail arrive (it proves mail, the hash key and the database together).
- [ ] The certificate: `node scripts/domain-check.ts --domain jobhot.example` (on your machine) has no `FAIL`, and a `WARN` about fewer than 30 days left means renewal is failing: read the `proxy` log.
- [ ] Backups: `systemctl list-timers jobhot-backup.timer` shows a next run and the last one succeeded.
- [ ] Updates waiting for a reboot: `ls /var/run/reboot-required` (a kernel update; reboot in a quiet hour with `sudo reboot`, the stack restarts by itself, then repeat the first two lines). `make harden-check` still prints `0 failed`.
- [ ] Disk: `df -h /` and `docker system df`. Below 20% free, clean old images (`docker image prune`) and look at `/var/backups/jobhot`.
- [ ] After any restore, or if in doubt: the section 6.3 checks (no demo accounts, at least one administrator).
- [ ] Write the date, the tag and anything odd in your release notes (section 14).

## 12. Staging

Staging is the same stack with its own database, secrets and **fake mail** (a Mailpit container swallows every e-mail; nothing leaves the server). It exists so that a release meets a real stack, a real migration and a rollback before real users do. It normally has **its own server**, because production owns ports 80 and 443. Setting it up, reading its mail, the staging-only smoke account and the rehearsal of deploy, automatic rollback and restore are in `docs/runbook-release.md`; the short form:

```bash
make deploy ENV=staging TAG=<tag>                 # needs deploy/staging.env (own secrets and domain) and deploy/docker-compose.staging.yml
```

`ops.sh` refuses a staging env file that reuses a production secret, connection string or domain, and refuses to start staging without the fake-mail override.

Moving from the PHP site to this stack (importing the old data, the cutover and its rollback) is `docs/runbook-cutover.md`. The PHP build itself was removed in MIG-08; its last tree is the git tag `pre-mig-08`.

If you have only **one** server at first: do the whole rehearsal on it as `prod` with `SITE_ADDRESS=:80` and no DNS pointing at it (section 6.1), then wipe it before the real launch with `dcp down -v` (this deletes its volumes, the test data included; it is the one time `-v` is right) and start section 6 again for real.

## 13. When something goes wrong

Start with `make logs ENV=prod SERVICE=<service>` for `proxy`, `api`, `migrate` or `db`, and `dcp ps`.

| Symptom | Likely cause and fix |
|---|---|
| The API stops at start-up with a list of problems | A missing or placeholder value in `deploy/prod.env`. Fix **every** line listed (values are never printed) and redeploy. `docs/configuration.md`, "Fail fast". |
| `migrate` fails | The log names the patch or the grant that failed. The deploy stopped before the new API started, and the old tag was restored. A wrong `MARIADB_ROOT_PASSWORD` (changed in the file but not in the database) is the usual cause: section 9. |
| `up --wait` times out | A service never became healthy: `dcp ps`, then its log. The first start of `db` on a slow disk can take more than the default 180 s: run again with `WAIT=300`. |
| The site answers on http but https shows a certificate error or Caddy loops | The domain does not resolve to this server yet, port 80 or 443 is closed (firewall or provider), or the `caddy-data` volume was removed. Fix DNS first; do not restart in a loop. `docs/domain-dns-tls-mail.md` section 3. |
| Every visitor seems to come from one address, or rate limits trigger for everyone | The API does not trust the proxy's address. `NET_SUBNET` must match the compose network (default `172.28.0.0/16`) and must not collide with an existing Docker network. |
| No mail arrives | `Email__Smtp__*` wrong, the provider's daily cap, or outbound port 587 blocked by the server provider. Look for `smtp` in the API log. Gmail needs an app password. |
| "command denied" in the API log | A new query needs a database right the account lacks. Do not grant `ALL`; add the one right to `deploy/migrate/migrate.sh` and `scripts/check-migrate.sh` with the reason. |
| Disk full | `docker system df`, `docker image prune`, old bundles in `/var/backups/jobhot`, `journalctl --vacuum-size=200M`. Never delete a named volume. |
| Port 80 or 443 already in use | Another web server on the host (`sudo ss -ltnp | grep -E ':(80|443)\b'`). Stop and disable it. |
| A deploy was refused: `shares a value with prod.env` | A staging env file reuses a production value. Generate new ones. |
| You lost the private backup key | Every existing bundle is unreadable. Make a new key pair, run a backup at once, and keep two copies of the private key this time. |

If the site is down and you cannot tell why in ten minutes: roll back to the last good tag (section 8), then investigate.

## 14. Records to keep

Fill this in once the choices are made (`DEP-21`, `DEP-11`) and keep it current. It is the first thing a person taking over needs. **Do not write passwords here**; write where they are.

| Item | Value |
|---|---|
| Domain, registrar and who holds the account | |
| DNS host and who can log in | |
| VPS provider, data centre, server address, who can log in | |
| Mail provider or Gmail account, and who holds its login | |
| Backup storage provider and bucket, and the dead-man's-switch check | |
| Where the private backup key and its passphrase are kept (two places) | |
| Where the production env file is kept besides the server | |
| Registry and who can push | |
| Operator named on `/privacy` and the privacy e-mail address, and who reads it | |
| The lawyer who reviewed the legal text, and the date | |
| Release notes: date, tag, who deployed, anything odd | |

## 15. Where things are

| What | Where |
|---|---|
| The stack | `deploy/docker-compose.yml` (staging adds `deploy/docker-compose.staging.yml`) |
| Deploy, rollback, logs | `deploy/ops.sh` (through `make deploy`, `make rollback`, `make logs`; `make help` lists the rest) |
| The proxy: routing, headers, certificate | `deploy/Caddyfile`, `deploy/caddy/` (rate-limit build) |
| Database set-up and patches | `deploy/migrate/`, `backend/db/*.sql` |
| The smoke test | `scripts/smoke-deploy.sh` |
| Settings and secrets | `.env.example`, `docs/configuration.md` |
| Domain, DNS, certificate, mail, HSTS | `docs/domain-dns-tls-mail.md`, `scripts/domain-check.ts` |
| Go-live checks (headers, mail, rate limits) | `docs/runbook-go-05.md` |
| Staging, the rehearsal, before production | `docs/runbook-release.md` |
| Health URLs, the uptime check, the monitor and its alerts, logs, maintenance mode | `docs/monitoring.md`, `deploy/monitor.sh`, `make maintenance` |
| Error tracker (DSN, what is sent, privacy text) | `docs/error-tracking.md` |
| Server hardening, container limits, the image scan, who holds which token | `docs/server-hardening.md`, `deploy/harden-host.sh`, `scripts/scan-images.sh` |
| Backups and the restore drill | `docs/runbook-backup.md`, `deploy/backup.env.example`, `deploy/systemd/` |
| First administrator | `docs/first-admin.md` |
| A personal-data breach | `docs/runbook-breach.md` |
| Capacity and when to grow | `docs/capacity.md` |
| Why one server, one domain | `docs/decisions/ADR-frontend-host.md` |
| If the front end stays on Vercel for now | `docs/vercel-api-proxy.md`, `docs/custom-domain.md` (the API and database still need their own server; this guide's sections 3, 4, 7 to 10 apply to that server) |
