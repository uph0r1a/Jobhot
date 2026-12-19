#!/usr/bin/env bash
# Lints every GitHub Actions workflow with a pinned actionlint (DEP-08): expression and syntax errors, unknown inputs and outputs, shell mistakes in run steps (shellcheck rules),
# and script-injection patterns. A workflow nobody can run before it is merged needs this: CD and rollback only ever run on GitHub.
# Usage:   bash scripts/lint-workflows.sh          (actionlint from PATH when installed; otherwise the pinned release is downloaded once into .cache/actionlint/, linux x64, checked by sha256)
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=1.7.12
SHA256=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 # actionlint_${VERSION}_linux_amd64.tar.gz
fail() { echo "LINT WORKFLOWS: $*" >&2; exit 2; }
if command -v actionlint >/dev/null 2>&1; then
  AL=actionlint
else
  AL=".cache/actionlint/actionlint-$VERSION"
  if [[ ! -x "$AL" ]]; then
    [[ "$(uname -s)-$(uname -m)" == "Linux-x86_64" ]] || fail "actionlint is not installed and the pinned download is for linux x64 only; install actionlint $VERSION (https://github.com/rhysd/actionlint)"
    mkdir -p .cache/actionlint
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    curl -fsSL -m 120 -o "$tmp/al.tgz" "https://github.com/rhysd/actionlint/releases/download/v$VERSION/actionlint_${VERSION}_linux_amd64.tar.gz" || fail "could not download actionlint $VERSION"
    echo "$SHA256  $tmp/al.tgz" | sha256sum -c - >/dev/null 2>&1 || fail "the downloaded actionlint does not match the pinned sha256"
    tar -C "$tmp" -xzf "$tmp/al.tgz" actionlint && mv "$tmp/actionlint" "$AL" && chmod +x "$AL"
  fi
fi
"$AL" -color .github/workflows/*.yml
echo "workflows ok ($(ls .github/workflows/*.yml | wc -l) files)"
