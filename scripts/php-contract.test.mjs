import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// MIG-01: the frozen PHP contract. server/index.php (38 actions), docs/api/legacy-php.openapi.json (the spec) and backend/contract/golden/ (the recorded answers)
// must describe the same set of actions, the goldens must be complete and free of secrets, and the spec must be the one the generator writes. The replay against the
// real PHP is scripts/check-golden.sh (needs php and MariaDB; CI runs it in the `seed` job).
const root = process.cwd();
const read = (path) => readFileSync(join(root, path), 'utf8');
const php = [...read('server/index.php').matchAll(/if \(\$action === '([a-z-]+)'\)/g)].map((m) => m[1]);
const spec = JSON.parse(read('docs/api/legacy-php.openapi.json'));
const goldenDir = join(root, 'backend/contract/golden');
const files = readdirSync(goldenDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
const goldens = files.map((f) => ({ file: f, ...JSON.parse(readFileSync(join(goldenDir, f), 'utf8')) }));
const script = read('backend/contract/golden.py');

describe('the PHP action list', () => {
    it('is the 38 actions the migration plan talks about, each once', () => {
        expect(php).toHaveLength(38);
        expect(new Set(php).size).toBe(38);
    });
});

describe('docs/api/legacy-php.openapi.json', () => {
    const operations = Object.entries(spec.paths).flatMap(([path, item]) => Object.values(item).map((op) => ({ path, ...op })));

    it('is OpenAPI 3.0 and has exactly one operation per PHP action', () => {
        expect(spec.openapi).toMatch(/^3\.0\./);
        expect(operations.map((op) => op['x-action']).sort()).toEqual([...php].sort());
        for (const op of operations) expect(op.path).toBe(`/index.php?action=${op['x-action']}`);
    });

    it('marks who may call each action, and every non-public one needs the bearer token', () => {
        for (const op of operations) {
            expect(['public', 'user', 'admin'], op['x-action']).toContain(op['x-who']);
            expect(Boolean(op.security), op['x-action']).toBe(op['x-who'] !== 'public');
        }
    });

    it('has a body schema for every POST action, and POST means a body', () => {
        for (const [, item] of Object.entries(spec.paths)) {
            const [method, op] = Object.entries(item)[0];
            expect(Boolean(op.requestBody), op['x-action']).toBe(method === 'post');
        }
    });

    it('cites only golden files that exist, and every action cites at least one', () => {
        const names = new Set(goldens.map((g) => g.file.replace(/\.json$/, '')));
        for (const op of operations) {
            const cited = Object.values(op.responses).flatMap((r) => r['x-golden'] ?? []);
            expect(cited.length, op['x-action']).toBeGreaterThan(0);
            for (const name of cited) expect(names.has(name), name).toBe(true);
        }
    });

    it('is the file the generator writes from the PHP source table and the goldens (python3 backend/contract/build_openapi.py)', () => {
        try {
            execFileSync('python3', ['backend/contract/build_openapi.py', '--check'], { cwd: root, stdio: 'pipe' });
        } catch (error) {
            if (error.code === 'ENOENT') return; // no python3 on this machine: CI has it
            throw new Error(`the spec is out of date: run python3 backend/contract/build_openapi.py\n${error.stdout}`);
        }
    });
});

describe('backend/contract/golden/', () => {
    it('has one file per case in golden.py, numbered without gaps', () => {
        const cases = [...script.matchAll(/^case\("([a-z0-9-]+)", "([a-z-]+)"/gm)];
        expect(files).toHaveLength(cases.length);
        files.forEach((file, index) => {
            expect(file.startsWith(String(index + 1).padStart(3, '0') + '-'), file).toBe(true);
            expect(file, file).toBe(`${String(index + 1).padStart(3, '0')}-${cases[index][1]}.json`);
            expect(goldens[index].action, file).toBe(cases[index][2]);
        });
    });

    it('covers every PHP action at least once, and nothing else', () => {
        expect([...new Set(goldens.map((g) => g.action))].filter((a) => a !== 'no-such-action').sort()).toEqual([...php].sort());
    });

    it('each holds a request and a status and body', () => {
        for (const g of goldens) {
            expect(g.request.method, g.file).toMatch(/^(GET|POST)$/);
            expect(Number.isInteger(g.response.status), g.file).toBe(true);
            expect(typeof g.response.body, g.file).toBe('object');
        }
    });

    it('holds no token, password hash or secret: tokens are masked and one-time tokens stay placeholders', () => {
        for (const file of files) {
            const text = readFileSync(join(goldenDir, file), 'utf8');
            expect(text, file).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
            expect(text, file).not.toMatch(/\$2[aby]\$\d\d\$/);
            expect(text, file).not.toMatch(/JOBHOT_SECRET|MAIL_PASS|kzez sufv/);
        }
    });

    it('records for the one-time-code cases the placeholder, not the token PHP issued', () => {
        const reset = goldens.find((g) => g.file.endsWith('reset-password-ok.json'));
        expect(reset.request.body.verificationToken).toBe('{{verificationToken}}');
    });

    it('only the cases that need PHP-only storage are marked phpOnly', () => {
        expect(goldens.filter((g) => g.phpOnly).map((g) => g.name)).toEqual(['verify-otp-ok', 'verify-otp-used-twice', 'reset-password-other-email', 'reset-password-ok', 'login-after-reset']);
    });
});

describe('the differences the .NET adapter is allowed to have (KNOWN_DIFFERENCES in golden.py)', () => {
    const block = script.match(/KNOWN_DIFFERENCES = \{([\s\S]*?)\n\}/)[1];
    const named = [...block.matchAll(/^\s+"([a-z0-9-]+)":/gm)].map((m) => m[1]);
    const caseNames = new Set(goldens.map((g) => g.name));

    it('name only cases that exist, each once, each with a written reason', () => {
        expect(new Set(named).size).toBe(named.length);
        for (const name of named) expect(caseNames.has(name), name).toBe(true);
        for (const match of block.matchAll(/^\s+"([a-z0-9-]+)":\s*(.+),$/gm)) expect(match[2] === 'GONE' || match[2].length > 8, match[1]).toBe(true); // GONE is the written reason for an action the adapter does not serve
    });

    it('include the four actions the adapter does not serve and the SEC-01 forged-token cases', () => {
        for (const action of ['get-users', 'get-employers', 'send-confirm-email', 'get-jobs-by-industry']) {
            expect(
                goldens.filter((g) => g.action === action).every((g) => named.includes(g.name)),
                action,
            ).toBe(true);
        }
        expect(named).toContain('forged-token-admin-stats');
        expect(named).toContain('forged-token-delete-job');
    });

    it('docs/api/README.md exists and says how to record and replay', () => {
        expect(existsSync(join(root, 'docs/api/README.md'))).toBe(true);
        expect(read('docs/api/README.md')).toMatch(/scripts\/check-golden\.sh/);
    });
});
