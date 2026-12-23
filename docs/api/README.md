# API description

`v1.openapi.json` describes `/api/v1` (OpenAPI 3.0.3). The API builds it from route metadata; `bash scripts/openapi-v1.sh --check` fails on drift and without `--check` rewrites it.

The frozen PHP contract (MIG-01: the spec of the `?action=` actions and the golden answers) was removed with the PHP build (MIG-08).
