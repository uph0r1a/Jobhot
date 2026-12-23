# The frozen PHP contract (MIG-01)

`server/index.php` is retired in favour of the ASP.NET Core API (MIG-08). Before it goes, what it does is written down twice, so the new API can be held to it and
nobody has to read PHP to learn it:

| What | Where | How it was made |
|---|---|---|
| The **spec**: the 38 actions, who may call each, what they accept, every answer PHP gives, notes on the quirks | `docs/api/legacy-php.openapi.json` (OpenAPI 3.0.3, valid by `swagger-cli validate`) | `python3 backend/contract/build_openapi.py`: the rules per action are read from `server/index.php` into a table in that script, the response examples and schemas come from the goldens |
| The **golden tests**: 130 calls and the exact answers of the running PHP | `backend/contract/golden/NNN-name.json`, run by `backend/contract/golden.py` | recorded from the real PHP 8.3 on the committed seed, in a fixed order |

## Replay it

```bash
bash scripts/check-golden.sh        # or: make golden
```

Seeds the local scratch database (DROPS `jobhot`), starts `php -S`, sets one known password on the seeded accounts, replays the 130 calls and compares each
answer. Needs `php` and `mariadb` (`bash scripts/bootstrap-container.sh` installs both on a bare Debian/Ubuntu box). CI runs it in the `seed` job. It was run
three times in a row on one machine with the same result, so the goldens are deterministic.

To hold the **.NET legacy adapter** to the same contract, start it on a freshly reset database (`bash scripts/reset-db.sh`, which also applies the patches) and run

```bash
python3 backend/contract/golden.py --base http://127.0.0.1:8082 --mysql-cli "mariadb -uroot jobhot" --prepare --target dotnet
```

`--target dotnet` skips the five cases that need PHP's own one-time-code table, and prints `KNOWN` instead of failing for the differences listed (with a reason each)
in `KNOWN_DIFFERENCES`: the four actions the adapter does not serve, SEC-01 (forged tokens), SEC-05 (only active jobs are public), UI-04 (icon keys). Any other
difference is a bug in the adapter.

## Re-record it (only when PHP itself is deliberately changed)

```bash
bash scripts/check-seed.sh
python3 backend/contract/golden.py --base http://127.0.0.1:8081 --mysql-cli "mariadb -uroot jobhot" --prepare --record   # php -S 127.0.0.1:8081 -t server must be running
python3 backend/contract/build_openapi.py
```

## What is masked, and why

Login tokens (`<token>`), a time-stamp that is "now" (`<now>`) and `daysLeft` (computed from today) change on every run; the order of `categoryStats` among equal
counts is not defined by PHP. Everything else is compared exactly, including the Vietnamese messages and the keys of every row.

## What is not covered

The success answers of `forgot-password` and `send-confirm-email` depend on a working mail server, so they are described in the spec but not recorded (the 400s and
the "unknown address" answer are). PHP behaviour under load, file size limits above a few kilobytes, and the CORS headers are not goldens.

## The defects it freezes

PHP never checks a token's signature (SEC-01: a forged administrator token is accepted: goldens 015, 124, 125), returns pending and closed jobs to everyone
(SEC-05), keeps one-time codes in clear text and lets a reset token be replayed. These are recorded because they are the behaviour, not because they are wanted:
the .NET adapter is expected to differ exactly there. The PHP hotfixes of SEC-01/02/03 were **not** applied to the PHP file, because PHP does not stay live: it is
frozen as it was found and removed by MIG-08.

## The .NET API describes itself (MIG-02)

`docs/api/v1.openapi.json` is the OpenAPI 3.0.3 description of the new `/api/v1` routes (58 operations: paths, parameters, request bodies, responses, security,
the roles in `x-roles`, ProblemDetails errors). The API builds it from its own route metadata (`backend/src/JobHot.Api/Infrastructure/OpenApiDocument.cs`, no
NuGet package), so it cannot drift from the code unnoticed:

```bash
bash scripts/openapi-v1.sh --check   # fails when the committed copy differs from what the code serves
bash scripts/openapi-v1.sh           # rewrite it after an intended route change
```

The running API serves it at `/openapi/v1.json` only when `OpenApi__Enabled=true` (the default in Development, off elsewhere). The legacy `?action=` adapter is not
in it; its contract is `legacy-php.openapi.json`. Handlers that do not declare `Produces<T>` show a plain `200` without a body schema (follow-up row).
