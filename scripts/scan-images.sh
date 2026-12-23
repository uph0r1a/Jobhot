#!/usr/bin/env bash
# Image vulnerability scan (DEP-12): builds the images this project ships, saves each to a tarball and scans it with Trivy. Fails on any HIGH or CRITICAL
# finding that has a fix available (--ignore-unfixed: nothing can be done about the others except choosing another base image). Reviewed exceptions go in
# .trivyignore, each with an expiry date (`CVE-2026-1234 exp:2027-03-01`) so they come back to be looked at.
#
#   bash scripts/scan-images.sh                 build and scan: web, api, proxy (the three we build) and db (mariadb:10.11, pulled)
#   IMAGES="api db" bash scripts/scan-images.sh only those
#   SKIP_BUILD=1 ... uses the images already on this machine (jobhot-web:scan, jobhot-api:scan, jobhot-proxy:scan)
# CI runs it as job `image-scan` and weekly (.github/workflows/image-scan.yml): a new CVE appears without any commit of ours.
#
# The scanner is the Trivy image at the version below, run as a container that sees only the tarballs (no Docker socket: the scanner never gets control of the host).
# It is deliberately NOT the aquasecurity/trivy-action GitHub Action: in March 2026 76 of its 77 tags were force-pushed to malicious commits (GHSA-69fq-xp46-6x23),
# and the Trivy binary and images 0.69.4 to 0.69.6 were malicious too. 0.69.3 is the version that advisory lists as clean (immutable release). Move to a newer
# one only after reading its release notes, and pin it by digest when you do: `bash scripts/pin-trivy.sh [version]` resolves the digest, verifies the cosign signature and rewrites the default below (DEP-23).
# scripts/hardening.test.mjs refuses `latest`, a missing tag, and the action.
set -uo pipefail
cd "$(dirname "$0")/.."

TRIVY_IMAGE="${TRIVY_IMAGE:-ghcr.io/aquasecurity/trivy:0.69.3}"
IMAGES="${IMAGES:-web api proxy db}"
SEVERITY="${SEVERITY:-HIGH,CRITICAL}"
case "$TRIVY_IMAGE" in
  *@sha256:*) ;;
  *:latest|*:) echo "REFUSED: TRIVY_IMAGE must be a fixed version or digest, not '$TRIVY_IMAGE' (see the header)" >&2; exit 2 ;;
  *:*) ;;
  *) echo "REFUSED: TRIVY_IMAGE '$TRIVY_IMAGE' has no tag: an untagged name means latest (see the header)" >&2; exit 2 ;;
esac
command -v docker >/dev/null || { echo "docker is not installed" >&2; exit 2; }

W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
failed=0

build() { # build <name>: leaves the image tag in $REF
  case "$1" in
    web)   REF=jobhot-web:scan;   [[ "${SKIP_BUILD:-0}" == 1 ]] || docker build -q -t "$REF" . >/dev/null ;;
    api)   REF=jobhot-api:scan;   [[ "${SKIP_BUILD:-0}" == 1 ]] || docker build -q -f backend/Dockerfile -t "$REF" backend >/dev/null ;;
    proxy) REF=jobhot-proxy:scan; [[ "${SKIP_BUILD:-0}" == 1 ]] || docker build -q -f deploy/caddy/Dockerfile -t "$REF" . >/dev/null ;;
    db)    REF=mariadb:10.11;     docker pull -q "$REF" >/dev/null ;;
    *) echo "unknown image '$1' (web api proxy db)" >&2; return 2 ;;
  esac
}

ignore_args=()
if [[ -f .trivyignore ]]; then cp .trivyignore "$W/.trivyignore"; ignore_args=(--ignorefile /scan/.trivyignore); fi
docker volume inspect jobhot-trivy-cache >/dev/null 2>&1 || docker volume create jobhot-trivy-cache >/dev/null

for name in $IMAGES; do
  echo "== $name =="
  build "$name" || { echo "FAIL  $name: could not build or pull it" >&2; failed=1; continue; }
  docker save -o "$W/$name.tar" "$REF" || { echo "FAIL  $name: could not save it" >&2; failed=1; continue; }
  if docker run --rm -v "$W:/scan:ro" -v jobhot-trivy-cache:/root/.cache/trivy "$TRIVY_IMAGE" image --input "/scan/$name.tar" \
       --scanners vuln --severity "$SEVERITY" --ignore-unfixed --exit-code 1 --no-progress "${ignore_args[@]}"; then
    echo "PASS  $name: no $SEVERITY finding with a fix available"
  else
    echo "FAIL  $name: see the table above (fix: rebuild on a newer base image; or add a reviewed exception with an expiry to .trivyignore)" >&2; failed=1
  fi
  rm -f "$W/$name.tar"
done
exit $failed
