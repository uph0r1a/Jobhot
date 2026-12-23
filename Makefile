# One-command entry points (DEP-09). `make` or `make help` lists them; each is a thin wrapper around a script you can also run directly.
# New contributors and agents should not need tribal knowledge: everything below is also in AGENTS.md.
SHELL := /bin/bash
# These reach deploy/ops.sh and the scripts when given on the command line (make deploy ENV=staging TAG=v1).
export TAG CONFIRM SMOKE_URL SERVICE TAIL WAIT NO_PULL
.DEFAULT_GOAL := help

.PHONY: frames frames-seed responsive a11y help dev dev-reset test e2e check build web-image api-image seed-check reset-db backup backup-check restore logs deploy rollback ops-compose-test scan harden-check maintenance monitor monitor-test visual visual-update vitals

help: ## List the targets
	@awk 'BEGIN { FS = ":.*## " } /^[a-zA-Z0-9_-]+:.*## / { printf "  make %-13s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@echo
	@echo "  Variables: FILE=<backup.sql.gz> and CONFIRM=<database name> for restore; ENV=staging|prod, TAG, CONFIRM=prod and SMOKE_URL for deploy and rollback."

dev: ## Start the local stack: seed database + API + Vite (Ctrl-C stops it)
	bash scripts/dev-up.sh

dev-reset: ## Same as dev, after dropping and re-importing the local database
	bash scripts/dev-up.sh --reset

test: ## Unit tests: front end (Vitest), back end (xUnit, when the .NET SDK is installed) and the deploy script's logic
	npm test
	bash scripts/test-ops.sh
	bash scripts/smoke-deploy.test.sh
	bash scripts/test-ci-deploy.sh
	bash scripts/backup-offsite.test.sh
	@if command -v dotnet >/dev/null 2>&1; then dotnet test backend/JobHot.slnx -c Release; else echo "dotnet SDK not found: back-end unit tests skipped"; fi

e2e: ## Back-end end-to-end checks against the in-memory harness (needs the .NET SDK, curl, python3)
	bash backend/tests/run-e2e.sh

check: ## Every gate CI runs: typecheck, lint, format, tests, build, audit, back end
	bash scripts/check.sh

build: ## Production build of the front end (and the API, when the .NET SDK is installed)
	npm run build
	@if command -v dotnet >/dev/null 2>&1; then dotnet build backend/JobHot.slnx -c Release; else echo "dotnet SDK not found: API build skipped"; fi

vitals: ## Core Web Vitals on a throttled mid-range phone: LCP < 2.5 s, CLS < 0.1, INP < 200 ms (UI-17; needs Playwright + Chromium, about 2 minutes)
	npm run build
	python3 scripts/vitals-check.py

frames: ## Home, Jobs and Job detail against docs/design/frames at 360 / 768 / 1024 / 1440 px (DES-06; needs Playwright + Chromium; FRAMES_SHOTS=dir saves screenshots)
	npm run build
	python3 scripts/frames-check.py --selftest
	python3 scripts/frames-check.py

frames-seed: ## The same three screens on the real seed data (local MariaDB: bash scripts/reset-db.sh first), with the filter sheet and the empty/error/loading states (DES-06)
	npm run build
	python3 scripts/frames-seed.py

responsive: ## Layout at 360 / 768 / 1024 / 1440 px: no horizontal scroll, touch targets of 44 px or more (UI-15; needs Playwright + Chromium, about 2 minutes)
	npm run build
	python3 scripts/responsive-check.py --selftest
	python3 scripts/responsive-check.py

a11y: ## Accessibility: axe in both themes, keyboard walk with visible focus, dialogs, reduced motion (UI-16; needs Playwright + Chromium, about 3 minutes)
	npm run build
	python3 scripts/a11y-check.py

visual: ## Photograph the component gallery and compare with tests/visual/baselines (UI-18; needs Playwright + Pillow with a Chromium)
	npm run build:gallery
	python3 scripts/visual-check.py

visual-update: ## Rewrite the visual baselines after a change you meant, then LOOK at the pictures (git diff) before committing (UI-18)
	npm run build:gallery
	python3 scripts/visual-check.py --update

web-image: ## Build the web image (Dockerfile) and check it: fallback, cache headers, CSP, hidden paths, contents (needs a Docker daemon)
	bash scripts/smoke-web-image.sh

api-image: ## Build the API image (backend/Dockerfile), run it against a throw-away MariaDB and check it (needs a Docker daemon)
	bash scripts/smoke-api-image.sh

ops-compose-test: ## Drive deploy/ops.sh through the real docker compose with stand-in services (needs a Docker daemon; STANDIN_BASE=<image with python3> skips the pull)
	bash scripts/test-ops-compose.sh

scan: ## Build the web, API and proxy images, pull the database image and scan all four for HIGH/CRITICAL findings with a fix (DEP-12; needs a Docker daemon and network)
	bash scripts/scan-images.sh

harden-check: ## On the SERVER: report whether SSH, firewall, Docker ports, updates and fail2ban are hardened (DEP-12; read-only, run with sudo)
	sudo bash deploy/harden-host.sh check

proxy-image: ## Build the Caddy image with the rate-limit module (deploy/caddy/Dockerfile) and check it, incl. the 31st sign-in POST being a 429 (needs a Docker daemon)
	bash scripts/smoke-caddy-image.sh

seed-check: ## Import backend/db/seed/jobhot.sql as a fresh clone would and assert it (DROPS the local jobhot database)
	bash scripts/check-seed.sh

golden: ## MIG-01: replay the 130 recorded PHP answers against the real PHP on a freshly seeded scratch database (DROPS the local jobhot database; needs php and mariadb)
	bash scripts/check-golden.sh

reset-db: ## Drop and re-import the local database, then apply backend/db/*.sql
	bash scripts/reset-db.sh

backup: ## Back up the database to backups/<db>-<stamp>.sql.gz (verified, mode 600, newest 14 kept)
	bash scripts/db-backup.sh

backup-check: ## Prove backup and restore round-trip (DROPS the local jobhot database)
	bash scripts/check-backup.sh

restore: ## Replace the database from a backup: make restore FILE=backups/jobhot-<stamp>.sql.gz CONFIRM=jobhot
	@test -n "$(FILE)" || { echo "usage: make restore FILE=backups/jobhot-<stamp>.sql.gz CONFIRM=<database name>" >&2; exit 2; }
	bash scripts/db-restore.sh "$(FILE)"

logs: ## Follow logs: make logs ENV=staging|prod [SERVICE=api] on a server stack, make logs alone for the local dev logs
	@if [ -n "$(ENV)" ]; then bash deploy/ops.sh logs; else bash scripts/logs.sh; fi

# deploy and rollback drive the compose stack through deploy/ops.sh. The stack is deploy/docker-compose.yml (DEP-03); the images (DEP-01, DEP-02) must be built and
# pushed first (DEP-08). The script's logic is tested by scripts/test-ops.sh (part of `make test`) against a stand-in docker and by scripts/test-ops-compose.sh on real compose. Contract: header of deploy/ops.sh.
deploy: ## Deploy an image tag: make deploy ENV=staging|prod [TAG=...] [CONFIRM=prod] [SMOKE_URL=https://...]
	@case "$(ENV)" in staging|prod) ;; *) echo "usage: make deploy ENV=staging|prod [TAG=<image tag>] [CONFIRM=prod] [SMOKE_URL=<site address>]" >&2; exit 2;; esac
	@ENV="$(ENV)" bash deploy/ops.sh deploy

maintenance: ## Switch the 503 maintenance page on or off without a restart: make maintenance ENV=staging|prod MODE=on|off|status [CONFIRM=prod] (DEP-10)
	@case "$(ENV)" in staging|prod) ;; *) echo "usage: make maintenance ENV=staging|prod MODE=on|off|status [CONFIRM=prod]" >&2; exit 2;; esac
	@ENV="$(ENV)" MODE="$(MODE)" bash deploy/ops.sh maintenance

monitor: ## On the SERVER: run the monitor once and print what it finds (DEP-10; the timer runs it every 5 minutes)
	bash deploy/monitor.sh

monitor-test: ## On the SERVER: send a test message through ALERT_CMD, to prove alerts reach you (DEP-10)
	bash deploy/monitor.sh --test

rollback: ## Go back to the release before the current one: make rollback ENV=staging|prod [TAG=...] [CONFIRM=prod]
	@case "$(ENV)" in staging|prod) ;; *) echo "usage: make rollback ENV=staging|prod [TAG=<earlier tag>] [CONFIRM=prod] [SMOKE_URL=<site address>]" >&2; exit 2;; esac
	@ENV="$(ENV)" bash deploy/ops.sh rollback
