#!/usr/bin/env bash
# Runs every gate CI runs (.github/workflows/ci.yml). Run it before you push; paste its tail into the PR.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== front end =="
npm run typecheck
npm run lint
npm run format:check
npm run build # before the tests: some of them read dist/ (NEW-240)
npm test
bash scripts/test-ops.sh
bash scripts/test-harden-host.sh
bash scripts/test-monitor.sh
bash scripts/smoke-deploy.test.sh
bash scripts/test-ci-deploy.sh
bash scripts/lint-workflows.sh || [ $? -eq 2 ] || exit 1   # exit 2 = actionlint could not be fetched (offline): CI still lints
bash scripts/backup-offsite.test.sh
node scripts/check-csp.ts
node scripts/check-no-console.ts
# The two proxy checks need the caddy binary (and, for the browser one, Playwright + Chromium); CI always runs them, here they run when present.
if command -v caddy >/dev/null 2>&1 || [ -n "${CADDY_BIN:-}" ]; then
  python3 scripts/smoke-caddy.py
  python3 scripts/csp-browser-check.py
else
  echo "caddy not found: smoke-caddy.py and csp-browser-check.py skipped (CI still runs them)"
fi
# The glass safety check (DES-08) needs Playwright with a Chromium and Pillow; CI always runs it.
if python3 -c "import playwright, PIL" >/dev/null 2>&1; then
  python3 scripts/glass-check.py
else
  echo "playwright/pillow not installed: glass-check.py skipped (CI still runs it)"
fi
# The dialog / menu / toast shadows (UI-19) in both themes; same requirements as the glass check.
if python3 -c "import playwright, PIL" >/dev/null 2>&1; then
  python3 scripts/shadow-check.py
else
  echo "playwright/pillow not installed: shadow-check.py skipped (CI still runs it)"
fi
# Line length, line-height and wrapping of long text at phone and desktop widths (UI-03); same requirements as the glass check.
if python3 -c "import playwright" >/dev/null 2>&1; then
  python3 scripts/reading-check.py
else
  echo "playwright not installed: reading-check.py skipped (CI still runs it)"
fi
# The dark theme on every main route (UI-02): readable text, no light-only surface, both switches.
if python3 -c "import playwright" >/dev/null 2>&1; then
  python3 scripts/dark-check.py
else
  echo "playwright not installed: dark-check.py skipped (CI still runs it)"
fi
# Visual regression of the component library (UI-18): the gallery photographed against tests/visual/baselines. Needs Playwright + Pillow; `--update` after a change you meant.
if python3 -c "import playwright, PIL" >/dev/null 2>&1; then
  npm run build:gallery
  python3 scripts/visual-check.py --selftest
  python3 scripts/visual-check.py
else
  echo "playwright/pillow not installed: visual-check.py skipped (CI still runs it)"
fi
# Responsive layout (UI-15): four widths, no horizontal scroll, 44 px touch targets.
if python3 -c "import playwright" >/dev/null 2>&1; then
  python3 scripts/responsive-check.py --selftest
  python3 scripts/responsive-check.py
else
  echo "playwright not installed: responsive-check.py skipped (CI still runs it)"
fi
# The three public screens against the reference frames (DES-06): Home, Jobs, Job detail at four widths.
if python3 -c "import playwright" >/dev/null 2>&1; then
  python3 scripts/frames-check.py --selftest
  python3 scripts/frames-check.py
else
  echo "playwright not installed: frames-check.py skipped (CI still runs it)"
fi
# Accessibility (UI-16): axe, keyboard walk, focus rings, dialogs, reduced motion on the built app.
if python3 -c "import playwright" >/dev/null 2>&1; then
  python3 scripts/a11y-check.py
else
  echo "playwright not installed: a11y-check.py skipped (CI still runs it)"
fi
# The web image (DEP-02) needs a Docker daemon; CI always builds and checks it, here it runs when a daemon is reachable.
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  bash scripts/smoke-web-image.sh
  bash scripts/smoke-api-image.sh
else
  echo "no Docker daemon: smoke-web-image.sh and smoke-api-image.sh skipped (CI still runs them)"
fi
npm audit --audit-level=high
# Secrets in the working tree (SEC-26): needs `pip install detect-secrets==1.5.0`; CI scans the whole git history with gitleaks.
if command -v detect-secrets >/dev/null 2>&1; then bash scripts/secret-scan.sh; else echo "detect-secrets not installed: scripts/secret-scan.sh skipped (CI runs gitleaks)"; fi

echo "== back end =="
if command -v dotnet >/dev/null 2>&1; then
  dotnet build backend/JobHot.slnx -c Release
  dotnet test backend/JobHot.slnx -c Release --no-build
  # Known-vulnerable packages, direct and transitive (SEC-22, GO-02); the build already fails on high and critical ones.
  if dotnet list backend/JobHot.slnx package --vulnerable --include-transitive 2>&1 | tee /dev/stderr | grep -q "has the following vulnerable packages"; then echo "vulnerable packages found"; exit 1; fi
else
  echo "dotnet SDK not found: skipped (CI still runs it)"
fi

echo "All gates passed."
