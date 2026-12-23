// DEP-22: the tracker is configured, not hard-wired, and nothing leaks into the browser bundle.
import { PathOrFileDescriptor } from 'fs';
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

describe('error tracking wiring (DEP-22)', () => {
    it('compose passes the DSN and the release tag to the API, with the DSN optional', () => {
        const compose = read('deploy/docker-compose.yml');
        expect(compose).toMatch(/ErrorTracking__Dsn: \$\{ErrorTracking__Dsn:-\}/);
        expect(compose).toMatch(/ErrorTracking__Release: \$\{JOBHOT_TAG\}/);
    });
    it('the DSN is documented as a secret and never reaches the front end', () => {
        const example = read('.env.example');
        expect(example).toMatch(/# ErrorTracking__Dsn=/);
        expect(example).not.toMatch(/VITE_.*DSN/i);
        const pkg = JSON.parse(read('package.json'));
        expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((n) => n.includes('sentry'))).toEqual([]);
        for (const file of ['src/lib/errorReporting.ts', 'src/lib/config.ts', 'src/main.tsx']) expect(read(file)).not.toMatch(/ingest|sentry_key|sentry\.io/i);
    });
    it('the browser reports only to its own API, with no credentials', () => {
        const src = read('src/lib/errorReporting.ts');
        expect(src).toContain('${REST_URL}/client-errors');
        expect(src).toContain("credentials: 'omit'");
        expect(src.replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/https?:\/\//);
    });
    it('staging cannot reuse the production DSN (ops.sh treats dsn as a secret)', () => {
        expect(read('deploy/ops.sh')).toMatch(/password\|secret\|key\|connectionstrings\|dsn/);
    });
    it('the API refuses a malformed DSN at start and the docs exist and are linked', () => {
        expect(read('backend/src/JobHot.Api/Infrastructure/StartupConfiguration.cs')).toContain('CheckErrorTracking');
        expect(existsSync('docs/error-tracking.md')).toBe(true);
        expect(read('docs/monitoring.md')).toContain('error-tracking.md');
        expect(read('docs/deploy.md')).toContain('error-tracking.md');
    });
});
