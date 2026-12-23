import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// MIG-07: deploy/docker-compose.parallel.yml is the PHP half of the staging parallel run. These checks read the text, so they run without Docker.
const compose = readFileSync('deploy/docker-compose.parallel.yml', 'utf8');
const dockerfile = readFileSync('deploy/php-legacy/Dockerfile', 'utf8');
const runbook = readFileSync('docs/runbook-cutover.md', 'utf8');

describe('deploy/docker-compose.parallel.yml (MIG-07)', () => {
    it('has the two legacy services and nothing of the production stack', () => {
        expect(
            [...compose.matchAll(/^ {2}([a-z-]+):$/gm)]
                .map((m) => m[1])
                .filter((n) => ['legacy-db', 'php-legacy', 'api', 'db', 'proxy', 'migrate', 'mailpit'].includes(n))
                .sort(),
        ).toEqual(['legacy-db', 'php-legacy']);
    });

    it('publishes the PHP build on the loopback only, and nothing else', () => {
        const ports = [...compose.matchAll(/^\s+- '([^']*:\d+)'$/gm)].map((m) => m[1]);
        expect(ports).toEqual(['127.0.0.1:8081:8081']);
    });

    it('starts the legacy database read-only, with no password in the file and the dump mounted read-only from outside the repository', () => {
        expect(compose).toMatch(/command: \['--read-only=1'/);
        expect(compose).toMatch(/MARIADB_ROOT_PASSWORD: \$\{LEGACY_DB_ROOT_PASSWORD:\?/);
        expect(compose).toMatch(/MARIADB_PASSWORD: \$\{LEGACY_DB_PASSWORD:\?/);
        expect(compose).toMatch(/JOBHOT_DB_PASS: \$\{LEGACY_DB_PASSWORD:\?/);
        expect(compose).toMatch(/- \$\{LEGACY_DUMP_DIR:\?[^}]*\}:\/docker-entrypoint-initdb\.d:ro/);
        expect(compose).not.toMatch(/MARIADB_(ROOT_)?PASSWORD: [^$\s]/);
    });

    it('mounts the frozen PHP code read-only, runs it read-only without capabilities, and does not restart it', () => {
        expect(compose).toMatch(/- \.\.\/server:\/app:ro/);
        for (const setting of [/read_only: true/, /cap_drop: \[ALL\]/, /no-new-privileges:true/, /restart: 'no'/, /condition: service_healthy/]) expect(compose).toMatch(setting);
        expect([...compose.matchAll(/restart: '([^']+)'/g)].map((m) => m[1])).toEqual(['no', 'no']);
    });

    it('limits memory and processes on both services', () => {
        expect([...compose.matchAll(/mem_limit: (\w+)/g)].length).toBe(2);
        expect([...compose.matchAll(/pids_limit: \d+/g)].length).toBe(2);
    });

    it('says in its header what it is, that ops.sh does not manage it, and that it has not run on Docker', () => {
        expect(compose).toMatch(/NOT by deploy\/ops\.sh/);
        expect(compose).toMatch(/NOT run against Docker yet/);
        expect(compose).toMatch(/SEC-01, SEC-02/);
    });
});

describe('deploy/php-legacy/Dockerfile (MIG-07)', () => {
    it('installs only PDO MySQL, copies no code, and runs as a non-root user on port 8081', () => {
        expect(dockerfile).toMatch(/docker-php-ext-install pdo_mysql/);
        expect(dockerfile).not.toMatch(/^COPY /m);
        expect(dockerfile).toMatch(/^USER 65534:65534$/m);
        expect(dockerfile).toMatch(/"-S", "0\.0\.0\.0:8081", "-t", "\/app"/);
    });
});

describe('docs/runbook-cutover.md (MIG-07)', () => {
    it('names the tools and files it relies on, and they exist', () => {
        for (const file of [
            'backend/contract/shadow_compare.py',
            'deploy/docker-compose.parallel.yml',
            'backend/import/legacy_import.py',
            'docs/legacy-import.md',
            'docs/deploy.md',
            'docs/first-admin.md',
            'docs/monitoring.md',
            'docs/runbook-backup.md',
            'docs/runbook-release.md',
            'docs/vercel-api-proxy.md',
            'docs/domain-dns-tls-mail.md',
            'scripts/check-import.sh',
            'scripts/check-no-test-users.sh',
        ]) {
            expect(runbook, file).toContain(file);
            expect(existsSync(file), file).toBe(true);
        }
    });

    it('carries the three phases, the rollback rule and the closing of the PHP window', () => {
        for (const text of ['## A. The parallel run', '## B. The cutover', '## C. Afterwards', '**Rollback.**', 'A6. Close the window', 'VITE_API_URL', 'Do not run both sites writable at once'])
            expect(runbook, text).toContain(text);
    });

    it('uses the same compose invocation as the header of the compose file', () => {
        expect(runbook).toContain('-f deploy/docker-compose.yml -f deploy/docker-compose.staging.yml -f deploy/docker-compose.parallel.yml');
        expect(compose).toContain('-f deploy/docker-compose.yml -f deploy/docker-compose.staging.yml -f deploy/docker-compose.parallel.yml');
    });
});
