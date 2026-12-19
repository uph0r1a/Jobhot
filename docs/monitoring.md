# Health and monitoring (DEP-10)

What watches the site, how you are told, how to read the logs, and how to put the site into maintenance mode. It is written for one person running one server: nothing here needs a monitoring product, a log server or a NuGet package. The install is in section 3; the rest you can read when something happens.

**What is proven and what is not.** `deploy/monitor.sh`, the alert scripts and the maintenance switch are tested against stand-ins (`bash scripts/test-monitor.sh`, `bash scripts/test-ops.sh`, `npx vitest run scripts/monitoring.test.mjs`). **Nothing here has run on a real server, against the real images, or through a real Caddy yet** (no Docker Hub, no Caddy binary, no .NET packages in the sandbox that wrote it): `TEST.md` (DEP-10) lists the one run that proves it.

## 1. What you get

| You want to know | What tells you | How it reaches you |
|---|---|---|
| The site is down, from outside (DNS, the server, the network, Caddy, TLS) | an **external uptime service** asking `https://<domain>/healthz` every few minutes (section 2) | its own e-mail or push alert |
| The API or the database stopped answering | `/healthz` (the API's `/health/ready`, which asks the database) from the external service **and** from `deploy/monitor.sh` | the external service, and your alert command |
| A container is down or unhealthy, the disk is filling, the CPU is saturated, memory is short, the database is out of connections, the certificate will not renew, a backup is missing, errors are piling up | `deploy/monitor.sh`, every 5 minutes (section 4) | your alert command (ntfy, Telegram, or your own) |
| The server or the monitor itself stopped | a **dead-man's-switch**: the monitor pings a URL on every run, and the service alerts when the pings stop (`PING_URL`) | that service's alert |
| What happened | JSON logs from the API and the proxy (section 5) | `make logs`, `docker logs` |
| The site is down **on purpose** | maintenance mode: a 503 page, no restart (section 7) | visitors see it; the monitor stays quiet and reminds you if you forget it |

## 2. Health URLs and the external uptime check

| URL | Where it answers | What it means |
|---|---|---|
| `/health/live` | inside the API container only (`http://127.0.0.1:8080/health/live`) | the process is running. It asks nothing else, so it never flaps with the database. |
| `/health/ready` | inside the API container only | the API can reach the database (`SELECT`-level connection). The image's `HEALTHCHECK`, `make deploy` and the compose `depends_on` use this. |
| **`/healthz`** | **public**, through the proxy | the same as `/health/ready`, reduced to a status code and one word: **200 `Healthy`**, **503 `Unhealthy`**. It is for your uptime service. No version, no timings, no details: the reason stays in the logs. |
| `/health/*` (anything else) | public: **404** | hidden on purpose (`deploy/Caddyfile`). |

**Set up the external check (once, about ten minutes).** Use any uptime service with a free tier that checks every 5 minutes or faster (UptimeRobot, Better Stack, Freshping and others: their free limits change, read the current ones). Create:

1. An **HTTP(s) monitor** on `https://<your domain>/healthz`, every 5 minutes, alert after 2 failed checks, alerts to your e-mail **and** the phone app if it has one. A keyword check for `Healthy` is better than a status check alone if it offers it.
2. A second monitor on `https://<your domain>/` (the front page, served by the proxy without the API).
3. If it offers a certificate-expiry alert, switch it on (14 days).

The external service sees what `deploy/monitor.sh` cannot (the server being off, DNS, a routing problem) and the monitor sees what the service cannot (disk, containers, errors). You want both; do not skip the external one because the monitor exists. A free status page is optional and is not needed for one operator.

## 3. Install the monitor on the server

Needs the stack from `docs/deploy.md` running, and the `deploy` account in the `docker` group.

```bash
# 1. Where alerts go. Pick ONE route and do its part now.
#    ntfy (a push notification, free, no account): install the ntfy app on your phone, subscribe to a topic with a long random name:
openssl rand -hex 12                         # e.g. 3f9a... -> topic "jobhot-3f9a..." ; treat the name like a password: on ntfy.sh anyone who knows it can read and write it
#    Telegram: talk to @BotFather, /newbot, keep the token; send your bot one message; your chat id is in
#    https://api.telegram.org/bot<TOKEN>/getUpdates  (message.chat.id)

# 2. The settings file (mode 600, owned by deploy: it holds the token)
sudo install -d -o deploy -g deploy -m 750 /etc/jobhot
sudo install -m 600 -o deploy -g deploy /opt/jobhot/deploy/monitor.env.example /etc/jobhot/monitor.env
sudoedit /etc/jobhot/monitor.env             # ENV_NAME, the alert lines for your route, PING_URL if you made one (section 1), BACKUP_DIR if you want

# 3. Prove the alert path BEFORE trusting it
cd /opt/jobhot && make monitor-test          # a test message must arrive on your phone
make monitor                                 # one real run: every line should say ok (or tell you what is wrong right now)

# 4. Turn it on
sudo cp deploy/systemd/jobhot-monitor.service deploy/systemd/jobhot-monitor.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now jobhot-monitor.timer
systemctl list-timers jobhot-monitor.timer   # next run in under 5 minutes
```

If the project is not in `/opt/jobhot` or the account is not `deploy`, edit the two `ExecStart`/`WorkingDirectory`/`User` lines first. The unit shows as **failed** while a problem is active (the script exits 1) and goes green when it is fixed: `systemctl status jobhot-monitor` is a quick look.

**The drill (do it once, it takes ten minutes).** `docker stop jobhot-prod-api-1`. Within about 10 minutes you must get a `PROBLEM:` message that names the API and the site; `docker start jobhot-prod-api-1`; within another 10 you must get `RECOVERED:`. If you get neither, the monitor is not doing its job: `journalctl -u jobhot-monitor -n 50`.

**What you are told, and when.** A message when a problem **starts**, a reminder (`STILL:`) every `REPEAT_MIN` minutes (default 6 hours) while it stays, and `RECOVERED:` when it ends. Several findings in one run go out as **one** message. If the alert command itself fails, nothing is recorded as sent and the next run tries again.

## 4. What the monitor checks

| Key | A problem when | Usual cause and first action |
|---|---|---|
| `site_ready` | `https://<domain>/healthz` does not answer 200 (three tries) | The API or the database is down or cut off. `make logs ENV=prod SERVICE=api`, then `SERVICE=db`. |
| `site_front` | `https://<domain>/` does not answer 200 | The proxy or Caddy is down, or the certificate failed. `make logs ENV=prod SERVICE=proxy`. |
| `containers` | a service is not running, is `unhealthy`, is still `health: starting`, or `migrate` did not exit with 0 | `docker ps -a`, then that service's logs. A failed `migrate` means the last deploy did not finish: `make rollback`. |
| `disk` | `/` or Docker's data directory is over 80% (warning) or 90% (critical) | `docker system df`; `docker image prune -a` removes unused images; look at old backups in `BACKUP_OUT_DIR`; the uploaded files volume grows with CVs and avatars (`docs/capacity.md`). |
| `load` | the 5-minute load average is at least 2 per core | `top`, `docker stats --no-stream`. A crawler, a loop or a too-small server: `docs/capacity.md`. |
| `memory` | less than 10% of memory is available | `docker stats --no-stream`; a container near its `mem_limit` restarts by itself; repeated alerts mean the server is too small. |
| `database` | the database does not answer its own health check | `make logs ENV=prod SERVICE=db`; disk full is the usual reason. |
| `database_connections` | 80% of `max_connections` is in use | a connection leak in the API, or traffic beyond the plan. |
| `api_errors` | 5 or more `Error`/`Critical` lines from the API since the last run | the message names the most frequent ones. `docker logs --since 30m jobhot-prod-api-1 \| grep '"LogLevel":"Error"'`. |
| `http_5xx` | 5 or more responses with a 5xx status since the last run | the API is failing requests; same logs. |
| `certificate` | the certificate expires within 14 days, or cannot be read | Caddy renews at 30 days, so this means renewal is broken: `docs/domain-dns-tls-mail.md` section 3 (port 80 open, DNS right, the data volume kept). |
| `backup` | (only if `BACKUP_DIR` is set) the newest file there is over 36 hours old | `systemctl status jobhot-backup`; `docs/runbook-backup.md`. |
| `maintenance_left_on` | maintenance mode has been on for over 4 hours | `make maintenance ENV=prod MODE=off`. |
| `tooling` | `curl` or `docker` is not available to the monitor user | add the account to the `docker` group (`sudo usermod -aG docker deploy`, log in again), install curl. |

The thresholds are settings (`deploy/monitor.env.example`). They are starting points for a small server: after a month of `make monitor` output, move any that cry wolf. A threshold you silence by raising it to 100 is a check you have turned off.

**What a message never contains:** passwords, cookies, request bodies, query strings, stack traces, the `State` of a log line, or a visitor's address. An error line is cut to its category and message text (`JobHot.Api.Errors: Unhandled exception`); the detail stays in the log on the server.

## 5. Logs

**Format.** The API writes one JSON object per line to stdout (the .NET JSON console formatter, set by `Logging:Console` in `backend/src/JobHot.Api/appsettings.json`; local development uses the readable one-line format from `appsettings.Development.json`), UTC timestamps, with the request scope. Caddy writes one JSON object per request to stdout (the access log in `deploy/Caddyfile`) and its own messages to stderr. Docker keeps them and **rotates** them: 10 MB per file, 3 files per service (`logging:` in the compose file), so a chatty container cannot fill the disk, and the oldest lines go first. Roughly: tens of thousands of lines, hours to a few days depending on traffic. That is enough to look at "what just happened", not for an archive.

```bash
make logs ENV=prod SERVICE=api                                  # follow the API
docker logs --since 1h jobhot-prod-api-1 2>&1 | grep '"LogLevel":"Error"'
docker logs --since 1h jobhot-prod-proxy-1 2>&1 | grep -E '"status":5[0-9][0-9]'
docker logs --since 1h jobhot-prod-api-1 2>&1 | jq -r 'select(.LogLevel=="Error") | [.Timestamp,.Category,.Message] | @tsv'   # if jq is installed
journalctl -u jobhot-monitor --since today                      # what the monitor saw
```

**What is and is not in them.** The proxy's access log has the method, path (with its query string), status, size and duration; the visitor's address is cut to its /24 (IPv4) or /56 (IPv6) and **no request or response header is kept** (no cookies, no `Authorization`, no user agent). The API logs unhandled exceptions with their stack trace (a trace can contain a value from the request: it stays on the server, and the monitor never sends it). The privacy text must say that access logs exist, what they hold and for how long: that wording is `NEW-146` / `DEP-21` (a lawyer's call); this section is the fact to give them.

**Why not Serilog.** The row asked for "Serilog → files/stdout with rotation". Adding Serilog means new NuGet packages, and NuGet could not be reached from the sandbox that wrote this, so nothing could be built or tested. The built-in JSON console logger gives the same thing that matters here (structured, one line per event, on stdout where Docker rotates it) with no package. Files are the wrong sink anyway: the API's root filesystem is read-only (`docs/server-hardening.md` section 3), so a file sink would need a writable volume to manage and rotate. If you later want Serilog (enrichers, a log server such as Seq or Loki), it is a self-contained change: the packages, `UseSerilog()` in `Program.cs`, the same stdout.

To see more or less: set a level, for example `Logging__LogLevel__Default=Information` in the env file (`.env.example`), then `make deploy`. Request logging of the API itself (`Microsoft.AspNetCore.Hosting.Diagnostics`) is left off: the proxy's access log has it, without the noise.

## 6. Error tracking

What exists: **every unhandled exception is logged with its stack trace** (`ExceptionHandling.cs`; the client only sees a generic message), and the monitor turns "5 or more in 5 minutes" into a message that names the most frequent ones. That is error tracking by the log, not a tracker: no grouping by stack trace, no release comparison, no "first seen in release X", no user count.

A tracker with grouping (Sentry or GlitchTip) is `DEP-22`: it is built without a vendor SDK, off until a DSN is set, and described in `docs/error-tracking.md`. The monitor stays as the safety net for when the tracker or the network to it is down.

## 7. Maintenance mode (the status note)

For a restore, a long migration, or anything else where the site must not take requests:

```bash
make maintenance ENV=prod MODE=on CONFIRM=prod      # everyone gets the 503 page within a second, no restart
make maintenance ENV=prod MODE=status
make maintenance ENV=prod MODE=off                  # needs no confirmation
```

**What visitors get:** every URL answers **503 Service Unavailable** with `Retry-After: 900` and the page `deploy/maintenance.html` (Vietnamese, then English; it reloads itself every minute; no script, no image, nothing from the API). Search engines treat a 503 as "come back later", so it does not hurt rankings.

**What keeps running:** the API, the database and the backups. Only the proxy stops forwarding. **The monitor stays quiet** (it skips the public checks and the 5xx count) and reminds you if it is still on after 4 hours. **A deploy still works** while it is on: the smoke test then checks only inside the API container and says so; turn maintenance off and run `make deploy` again, or `bash scripts/smoke-deploy.sh`, to prove the public site.

**How it works:** `deploy/ops.sh` puts a file called `on` in `deploy/.state/maintenance-<env>/`, which the proxy container mounts read-only; Caddy looks for it on every request (`@maintenance` in `deploy/Caddyfile`). Staging and production have separate folders. Each switch is logged in `deploy/.state/<env>.maintenance`. **The first time**, the proxy must have been started by a deploy of this version (it is what adds the mount): `make deploy` once, then the switch works. If you turn it on and the site still answers normally, that is why.

To change the wording, edit `deploy/maintenance.html` and deploy (it is part of the proxy image). Planned work: tell people beforehand (there is no banner in the app); the page itself is the note during the work. The application's own error and maintenance screens (`UI-14`) are separate: they cover a front end that is up but cannot reach the API, which this page does not.

## 8. Not done, and not verified

- **A tracker with grouping** (Sentry/GlitchTip): built (`DEP-22`, `docs/error-tracking.md`); needs your DSN and the proof in its section 3.
- **A log archive or search** (Loki, Seq, a hosted service): not needed at this size; Docker's rotation is the retention. Add one when you need to look back further than the rotation allows.
- **Metrics and graphs** (Prometheus, Grafana): the monitor answers "is something wrong", not "how has it been trending". `docker stats` and `top` are the trend tools until then.
- **Not run:** the monitor on a real server, Caddy with the new `log`, `@maintenance` and `/healthz` blocks (`python3 scripts/smoke-caddy.py` checks them against a real Caddy: it needs the binary), the JSON log lines of the real API (the monitor's error parsing assumes the .NET JSON formatter's field order `Category`, `Message`), a real alert on a real phone. `TEST.md` (DEP-10).
