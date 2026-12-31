#!/usr/bin/env bash
# Pins the scanner image in scripts/scan-images.sh by digest (DEP-23). It resolves the digest of a Trivy version from the registry, checks the image's
# cosign signature against Aqua's GitHub Actions identity (the check GHSA-69fq-xp46-6x23 gives for 0.69.2/0.69.3), and only then rewrites the default
# `TRIVY_IMAGE` line to `ghcr.io/aquasecurity/trivy:<version>@sha256:<digest>`. Nothing is written when any step fails.
#
#   bash scripts/pin-trivy.sh            pin 0.69.3, the clean version named by the advisory
#   bash scripts/pin-trivy.sh 0.70.1     another version: read its release notes first
#   DRY_RUN=1 bash scripts/pin-trivy.sh  print the line, change nothing
#
# Needs docker (buildx imagetools) and cosign (>= 2.x with --new-bundle-format) and a route to ghcr.io. Run it on your machine and commit the result.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${1:-0.69.3}"
REPO="ghcr.io/aquasecurity/trivy"
FILE="scripts/scan-images.sh"

[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "REFUSED: '$VERSION' is not a plain version such as 0.69.3 (no latest, no tag suffix)" >&2; exit 2; }
case "$VERSION" in
  0.69.4|0.69.5|0.69.6) echo "REFUSED: Trivy $VERSION was malicious (GHSA-69fq-xp46-6x23)" >&2; exit 2 ;;
esac
command -v docker >/dev/null || { echo "docker is not installed" >&2; exit 2; }
command -v cosign >/dev/null || { echo "cosign is not installed (https://docs.sigstore.dev/cosign/system_config/installation/)" >&2; exit 2; }

digest="$(docker buildx imagetools inspect "$REPO:$VERSION" | awk '/^Digest:/ {print $2; exit}')"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "could not read a sha256 digest for $REPO:$VERSION (got '$digest')" >&2; exit 1; }

cosign verify \
  --certificate-identity-regexp 'https://github\.com/aquasecurity/' \
  --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' \
  --new-bundle-format "$REPO@$digest" >/dev/null \
  || { echo "REFUSED: the signature of $REPO@$digest could not be verified; $FILE is unchanged" >&2; exit 1; }

line="TRIVY_IMAGE=\"\${TRIVY_IMAGE:-$REPO:$VERSION@$digest}\""
echo "verified: $REPO:$VERSION = $digest"
echo "$line"
[[ "${DRY_RUN:-0}" == 1 ]] && exit 0

tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
LINE="$line" awk 'BEGIN{l=ENVIRON["LINE"]} /^TRIVY_IMAGE="\$\{TRIVY_IMAGE:-/ && !done {print l; done=1; next} {print}' "$FILE" > "$tmp"
grep -qF "$digest" "$tmp" || { echo "could not find the TRIVY_IMAGE default line in $FILE" >&2; exit 1; }
# keep the file's own line endings and mode
cat "$tmp" > "$FILE"
echo "updated $FILE; commit it, then run CI and the weekly workflow (workflow_dispatch)"
