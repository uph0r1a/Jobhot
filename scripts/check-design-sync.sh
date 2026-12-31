#!/usr/bin/env bash
# DES-09: keep docs/design/frames/ and the code in sync. Pull requests only.
#
# If a PR changes a file that a frame depicts (the list below, also in docs/design/README.md) it must either change
# something under docs/design/frames/ too, or say why not in the PR description with ONE line:
#     Design sync: frames updated
#     Design sync: not needed: <reason>
# Frames are reference, not the source of truth for behaviour - "not needed" is a legitimate answer (e.g. a bug fix).
#
# Usage:  PR_BODY="$body" bash scripts/check-design-sync.sh [base-ref]      (base-ref default: origin/main)
set -euo pipefail
cd "$(dirname "$0")/.."

base="${1:-origin/main}"

# Files whose look the six frames show. Keep in step with the table in docs/design/README.md.
depicted='^(docs/design/tokens\.css|src/index\.css|src/pages/(Landing|Jobs|JobDetail)\.tsx|src/components/(layout|jobs)/.+\.tsx|src/components/ui/(Button|Chip|Field|CompanyAvatar|Logo)\.tsx)$'

changed="$(git diff --name-only "$base"...HEAD)"
touched="$(printf '%s\n' "$changed" | grep -E "$depicted" | grep -v '\.test\.tsx$' || true)"

if [ -z "$touched" ]; then
  echo "design-sync: no file shown in the frames changed - nothing to do."
  exit 0
fi

if printf '%s\n' "$changed" | grep -q '^docs/design/frames/'; then
  echo "design-sync: frames were updated together with the code - OK."
  exit 0
fi

line="$(printf '%s\n' "${PR_BODY:-}" | tr -d '\r' | grep -E '^Design sync: (frames updated|not needed: .+)$' | head -n 1 || true)"
if [ -n "$line" ]; then
  echo "design-sync: $line"
  exit 0
fi

echo "design-sync FAILED: this change touches files the design frames depict:" >&2
printf '  %s\n' $touched >&2
echo >&2
echo "Either update the matching frame in docs/design/frames/ (and docs/design/screenshots/ if you re-render it)," >&2
echo "or add one line to the PR description:  'Design sync: not needed: <reason>'  (see docs/design/README.md)." >&2
exit 1
