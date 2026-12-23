#!/usr/bin/env bash
# SEC-26 / GO-02: fails when the working tree contains a secret-looking string that is not in `.secrets.baseline`.
# The baseline lists what was reviewed on 2026-12-15 (fixtures in tests, the legacy PHP build under server/, example values in docs): none of it is a live credential.
# A NEW finding means: remove the secret and rotate it, or (for a fixture) add it to the baseline on purpose:
#     bash scripts/secret-scan.sh --update      then read the diff of .secrets.baseline before you commit it.
# Needs `pip install detect-secrets==1.5.0`. This scans the files on disk; it does NOT look at git history (that part of SEC-26 needs the real repository: see TEST.md).
set -euo pipefail
cd "$(dirname "$0")/.."
command -v detect-secrets >/dev/null || { echo "secret-scan: detect-secrets is not installed (pip install detect-secrets==1.5.0)" >&2; exit 2; }
EXCLUDE='node_modules|package-lock\.json|(^|/)dist/|coverage/|\.claude/|\.agents/|backend/(bin|obj)|backend/.*/(bin|obj)/|\.secrets\.baseline|skills-lock\.json'
if [[ "${1:-}" == "--update" ]]; then
  detect-secrets scan --all-files --exclude-files "$EXCLUDE" > .secrets.baseline
  echo "secret-scan: baseline rewritten; review 'git diff .secrets.baseline'"
  exit 0
fi
work="$(mktemp)"; trap 'rm -f "$work"' EXIT
detect-secrets scan --all-files --exclude-files "$EXCLUDE" > "$work"
python3 - "$work" .secrets.baseline <<'PY'
import json, sys
now, base = (json.load(open(p))["results"] for p in sys.argv[1:3])
known = {(f, s["hashed_secret"]) for f, v in base.items() for s in v}
new = [(f, s["line_number"], s["type"]) for f, v in now.items() for s in v if (f, s["hashed_secret"]) not in known]
for f, line, kind in sorted(new): print(f"secret-scan: NEW {kind} at {f}:{line}")
print(f"secret-scan: {len(new)} new finding(s), {sum(map(len, base.values()))} reviewed in the baseline")
sys.exit(1 if new else 0)
PY
