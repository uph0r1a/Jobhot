import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// DEP-13: docs/deploy.md is only useful while it matches the repository. These checks read the guide and fail when it names a file, a make target,
// a required setting or a build argument that does not exist, or stops covering one of the jobs it promises.
const doc = readFileSync('docs/deploy.md', 'utf8');
const compose = readFileSync('deploy/docker-compose.yml', 'utf8');
const makefile = readFileSync('Makefile', 'utf8');
const dockerfile = readFileSync('Dockerfile', 'utf8');

describe('docs/deploy.md (DEP-13)', () => {
    it('covers every job the row promises, as its own section', () => {
        const headings = [...doc.matchAll(/^##+ (.+)$/gm)].map((m) => m[1].toLowerCase());
        for (const topic of ['first-time server setup', 'dns records', 'configure', 'deploying a release', 'rolling back', 'rotating a secret', 'restoring', 'what to check after every release']) {
            expect(
                headings.some((h) => h.includes(topic)),
                topic,
            ).toBe(true);
        }
    });

    it('names only repository paths that exist', () => {
        const paths = new Set([...doc.matchAll(/`((?:deploy|scripts|docs|backend|src)\/[A-Za-z0-9_./-]+?)`/g)].map((m) => m[1].replace(/[.,:;]+$/, '')));
        expect(paths.size).toBeGreaterThan(30);
        // files the guide tells you to create, or that exist only on a server
        const created = new Set(['deploy/prod.env', 'deploy/staging.env', 'deploy/drill.env', 'deploy/.state/prod.releases', 'deploy/.state/<env>.releases']);
        for (const path of paths) {
            if (created.has(path) || path.includes('<')) continue;
            expect(existsSync(path), path).toBe(true);
        }
    });

    it('uses only make targets that exist', () => {
        const targets = new Set([...makefile.matchAll(/^([a-z][a-z0-9-]*):/gm)].map((m) => m[1]));
        const used = new Set([...doc.matchAll(/(?:^|`)make ([a-z][a-z0-9-]*)/gm)].map((m) => m[1]));
        for (const target of used) expect(targets.has(target), `make ${target}`).toBe(true);
        for (const target of ['deploy', 'rollback', 'logs', 'check']) expect(used.has(target), target).toBe(true);
    });

    it('the env-file example lists every setting the compose file requires', () => {
        const required = [...compose.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*):\?/g)].map((m) => m[1]).filter((name) => name !== 'JOBHOT_TAG');
        expect(required.length).toBeGreaterThan(8);
        const block = doc.slice(doc.indexOf('cat > deploy/prod.env'), doc.indexOf('\nEOF', doc.indexOf('cat > deploy/prod.env')));
        for (const name of new Set(required)) expect(block, name).toMatch(new RegExp(`^${name}=`, 'm'));
    });

    it('its production example keeps the account and the connection string in step and gives the secrets a safe shape', () => {
        const block = doc.slice(doc.indexOf('cat > deploy/prod.env'), doc.indexOf('\nEOF', doc.indexOf('cat > deploy/prod.env')));
        expect(block).toMatch(/MARIADB_PASSWORD=\$DBPASS/);
        expect(block).toMatch(/User ID=jobhot_app;Password=\$DBPASS/);
        expect(block).toMatch(/Security__HashKey=\$\(openssl rand -base64 32\)/);
        expect(block).toMatch(/Email__Smtp__Password=REPLACE-WITH/); // a placeholder the API's start-up check refuses
        expect(doc).toMatch(/chmod 600 deploy\/prod\.env/);
    });

    it('builds the web image with arguments the Dockerfile accepts', () => {
        const used = [...doc.matchAll(/--build-arg ([A-Z_]+)=/g)].map((m) => m[1]);
        expect(used).toEqual(expect.arrayContaining(['DEPLOY_ENV', 'VITE_OPERATOR_NAME', 'VITE_OPERATOR_ADDRESS', 'VITE_PRIVACY_EMAIL']));
        for (const name of used) expect(dockerfile, name).toMatch(new RegExp(`^ARG ${name}\\b`, 'm'));
    });

    it('names the volumes and the project the compose file really has', () => {
        for (const volume of ['db-data', 'api-files', 'api-keys', 'caddy-data']) {
            expect(compose, volume).toMatch(new RegExp(`^  ${volume}:`, 'm'));
            expect(doc, volume).toContain(volume);
        }
        expect(doc).toContain('jobhot-prod_api-files');
        expect(readFileSync('deploy/ops.sh', 'utf8')).toMatch(/PROJECT="jobhot-\$\{ENV_NAME\}"/);
    });

    it('never tells the reader to put a secret in a build argument, a VITE_ value or the repository', () => {
        expect(doc).toMatch(/Do not pass anything secret to a build/);
        expect(doc).toMatch(/never committed/);
        for (const line of doc.split('\n').filter((l) => l.includes('--build-arg'))) expect(line).not.toMatch(/PASSWORD|SECRET|HASHKEY|TOKEN/i);
    });
});
