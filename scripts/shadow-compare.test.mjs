import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// MIG-07: backend/contract/shadow_compare.py compares the PHP build and the .NET API on staging, and it must never write.
const source = readFileSync('backend/contract/shadow_compare.py', 'utf8');
const hasPython = spawnSync('python3', ['--version'], { stdio: 'ignore' }).status === 0;

describe.skipIf(!hasPython)('backend/contract/shadow_compare.py (MIG-07)', () => {
    it('passes its own self-test against two fake back ends', () => {
        const run = spawnSync('python3', ['backend/contract/shadow_compare.py', '--selftest'], { encoding: 'utf8' });
        expect(run.stdout + run.stderr).toMatch(/selftest: OK/);
        expect(run.stdout).not.toMatch(/^FAIL /m);
        expect(run.status).toBe(0);
    });

    it('exits 2 and says why when a back end cannot be reached', () => {
        const run = spawnSync('python3', ['backend/contract/shadow_compare.py', '--php', 'http://127.0.0.1:9', '--dotnet', 'http://127.0.0.1:9'], { encoding: 'utf8' });
        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/cannot compare/);
    });
});

describe('shadow_compare.py is read-only by construction', () => {
    it('allows GET and only the two sign-in POSTs, and refuses everything else before sending', () => {
        expect(source).toMatch(/LOGIN_PATHS = \("\/index\.php\?action=login", "\/api\/v1\/auth\/login"\)/);
        expect(source).toMatch(/if method != "GET" and not \(method == "POST" and path in LOGIN_PATHS\):\n\s+raise ReadOnlyViolation/);
        // every real call site (outside the self-test) uses GET, or POST to a login path
        const code = source.slice(0, source.indexOf('# Self test'));
        const methods = [...code.matchAll(/fetch\(\w+, "(\w+)"/g)].map((m) => m[1]);
        expect(new Set(methods)).toEqual(new Set(['GET', 'POST']));
        for (const m of code.matchAll(/fetch\(\w+, "POST", ("[^"]+")/g)) expect(m[1]).toMatch(/login/);
    });

    it('takes passwords from the environment, never from an argument', () => {
        expect(source).not.toMatch(/add_argument\("--[a-z-]*password/);
        expect(source).toMatch(/SHADOW_\{role\.upper\(\)\}_PASSWORD/);
    });

    it('compares what the site shows: visibility rule, jobs, details, categories, stats, saved, applications, profile, company, admin', () => {
        for (const area of ['"jobs"', '"job-detail"', '"job-hidden"', '"categories"', '"stats"', '"saved-jobs"', '"applications"', '"profile"', '"company"', '"admin-stats"', '"admin-users"'])
            expect(source, area).toContain(area);
        expect(source).toMatch(/job\.get\("status"\) == "active"/);
    });
});
