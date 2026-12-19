// MIG-05 (static part): every action of the old PHP API is accounted for in the .NET API: migrated through the legacy adapter,
// dropped on purpose, or listed here as not migrated. It reads the two sources, so a new PHP action or a removed adapter case fails the test.
// It cannot prove the .NET code builds or that the Ef* repositories work against MariaDB (no SDK/NuGet/database in most sessions): that stays in TODO.md.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const php = readFileSync('server/index.php', 'utf8');
const adapter = readFileSync('backend/src/JobHot.Api/Legacy/LegacyEndpoint.cs', 'utf8');
const readme = readFileSync('backend/README.md', 'utf8');

const phpActions = [...new Set([...php.matchAll(/\$action === '([a-z-]+)'/g)].map((m) => m[1]))].sort();
const adapterActions = new Set([...adapter.matchAll(/case "([a-z-]+)"/g)].map((m) => m[1]));

// Dropped on purpose (backend/README.md, BUG-31): unused or insecure.
const DROPPED = ['get-employers', 'get-users', 'send-confirm-email'];
// Replaced by a native route instead of a legacy-adapter case (BUG-14): get-jobs-by-industry -> GET /api/v1/me/recommended-jobs.
const NATIVE_ONLY = { 'get-jobs-by-industry': '/recommended-jobs' };
const v1 = readFileSync('backend/src/JobHot.Api/Endpoints/V1Endpoints.cs', 'utf8');

describe('legacy PHP actions vs the .NET API', () => {
    it('the PHP file still has the 38 actions this migration counted', () => {
        expect(phpActions).toHaveLength(38);
    });

    it('every action is migrated, dropped or replaced by a native route', () => {
        const unaccounted = phpActions.filter((a) => !adapterActions.has(a) && !DROPPED.includes(a) && !Object.hasOwn(NATIVE_ONLY, a));
        expect(unaccounted).toEqual([]);
    });

    it('the counts add up: 34 migrated + 3 dropped + 1 native-only', () => {
        const migrated = phpActions.filter((a) => adapterActions.has(a));
        expect([migrated.length, DROPPED.length, Object.keys(NATIVE_ONLY).length]).toEqual([34, 3, 1]);
    });

    it('the adapter has no action the PHP API never had', () => {
        expect([...adapterActions].filter((a) => !phpActions.includes(a))).toEqual([]);
    });

    it('every native-only replacement exists as a route, restricted to seekers', () => {
        for (const [action, route] of Object.entries(NATIVE_ONLY)) {
            const line = v1.split('\n').find((l) => l.includes(`MapGet("${route}"`));
            expect(line, `${action} -> ${route}`).toBeDefined();
            expect(v1.slice(v1.indexOf(`MapGet("${route}"`), v1.indexOf(`MapGet("${route}"`) + 400)).toContain('RequireRole(UserRole.User)');
        }
    });

    it('dropped actions are not served and are documented', () => {
        for (const a of DROPPED) {
            expect(adapterActions.has(a), a).toBe(false);
            expect(readme, a).toContain(a);
        }
    });

    it('the front end calls no action that is dropped or native-only', () => {
        const files = [];
        const walk = (dir) => {
            for (const name of readdirSync(dir)) {
                const p = join(dir, name);
                if (statSync(p).isDirectory()) walk(p);
                else if (/\.tsx?$/.test(p) && !p.includes('.test.')) files.push(p);
            }
        };
        walk('src');
        for (const f of files) {
            const text = readFileSync(f, 'utf8');
            for (const a of [...DROPPED, ...Object.keys(NATIVE_ONLY)]) expect(text, `${f} mentions ${a}`).not.toContain(a);
        }
    });
});
