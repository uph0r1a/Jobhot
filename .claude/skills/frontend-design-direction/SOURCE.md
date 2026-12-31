# Local changes to this skill (JobHot)

The skill comes from the source and commit pinned in `skills-lock.json`. One local change (`MIG-11`, 2026-12-24, accepted by the owner): the bundled checker
`scripts/check-evidence.js` was converted to `scripts/check-evidence.ts` (same checks, ES module, types) and the command in `SKILL.md` renamed to match.
The upstream file used `require`, which fails in this repository because `package.json` says `"type": "module"`. It needs Node 22.18 or newer.

`computedHash` in `skills-lock.json` still describes the upstream copy (the lock's hash algorithm is not reproducible by hand). Re-installing or
updating the skill would bring the `.js` file back, and `scripts/no-javascript.test.ts` would fail.
