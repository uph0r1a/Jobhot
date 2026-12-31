# API description

`v1.openapi.json` describes `/api/v1` (OpenAPI 3.0.3). The API builds it from route metadata; `bash scripts/openapi-v1.sh --check` fails on drift and without `--check` rewrites it.

Every handler declares what it answers (API-07): `Produces<T>` for a body, `Problems(...)` for its own errors, `Accepts<T>` where the body is read by hand. `openapi_check.py` fails on a 2xx body without a schema, and `e2e.py` fails when a real answer does not match the document. A new route with a body also needs a fake in `backend/tests/JobHot.Api.Harness` to be compared.

The frozen PHP contract (MIG-01: the spec of the `?action=` actions and the golden answers) was removed with the PHP build (MIG-08).

The front end's types are generated from this file (TS-06): after changing it, run `npm run api:types` and commit `src/lib/api.generated.ts`.
