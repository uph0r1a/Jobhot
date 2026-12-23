// DEP-18: static checks of the proxy image's recipe (deploy/caddy/Dockerfile, deploy/caddy/ratelimit.caddy). They cannot build it (CI's `proxy-image` job does, with
// scripts/smoke-caddy-image.sh, on a runner that reaches the Go module proxy); they stop the mistakes a build would only reveal late: a module pinned to a branch,
// a builder and a runtime on different Caddy versions, a rate-limit file installed where the Caddyfile does not import from, a script that no longer asks for the 31st request.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const dockerfile = read('deploy/caddy/Dockerfile');
const ratelimit = read('deploy/caddy/ratelimit.caddy');
const caddyfile = read('deploy/Caddyfile');
const smoke = read('scripts/smoke-caddy-image.sh');
const instructions = dockerfile
    .replace(/\\\r?\n\s*/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

describe('the proxy image recipe (DEP-18)', () => {
    it('builds and runs on the same Caddy version, a pinned one', () => {
        const version = /^ARG CADDY_VERSION=(\d+\.\d+\.\d+)$/m.exec(dockerfile)?.[1];
        expect(version).toBeDefined();
        expect(instructions).toContain('FROM caddy:${CADDY_VERSION}-builder AS build');
        expect(instructions).toContain('FROM caddy:${CADDY_VERSION}');
        expect(instructions.find((line) => line.startsWith('RUN xcaddy build'))).toContain('xcaddy build v${CADDY_VERSION}');
    });

    it('re-declares CADDY_VERSION inside the build stage, because an ARG before the first FROM is invisible to RUN lines (the failure of DEP-18)', () => {
        const from = instructions.indexOf('FROM caddy:${CADDY_VERSION}-builder AS build');
        const run = instructions.findIndex((line) => line.startsWith('RUN xcaddy build'));
        const redeclared = instructions.findIndex((line, i) => i > from && i < run && line === 'ARG CADDY_VERSION');
        expect(from).toBeGreaterThanOrEqual(0);
        expect(redeclared, 'no `ARG CADDY_VERSION` between the builder FROM and the xcaddy RUN').toBeGreaterThan(from);
    });

    it('pins the rate-limit module to a full commit, never to a branch or "latest"', () => {
        const run = instructions.find((line) => line.startsWith('RUN xcaddy build')) ?? '';
        const modules = [...run.matchAll(/--with\s+(\S+)/g)].map((m) => m[1]);
        expect(modules).toHaveLength(1);
        expect(modules[0]).toMatch(/^github\.com\/mholt\/caddy-ratelimit@[0-9a-f]{40}$/);
    });

    it('installs ratelimit.caddy in the folder the Caddyfile imports from', () => {
        const dir = /\{\$CADDY_CONF_DIR:([^}]+)\}\/\*\.caddy/.exec(caddyfile)?.[1];
        expect(dir).toBe('/etc/caddy/conf.d');
        expect(instructions).toContain(`COPY deploy/caddy/ratelimit.caddy ${dir}/ratelimit.caddy`);
        expect(instructions).toContain('COPY deploy/Caddyfile /etc/caddy/Caddyfile');
        expect(instructions).toContain('COPY --from=build /usr/bin/caddy /usr/bin/caddy');
    });

    it('limits sign-in to 30 events a minute per client address, on the routes the API uses', () => {
        expect(ratelimit).toMatch(/key\s+\{client_ip\}/);
        expect(ratelimit).toMatch(/events\s+30\b/);
        expect(ratelimit).toMatch(/window\s+1m\b/);
        expect(ratelimit).toMatch(/path\s+\/api\/v1\/auth\/\*/);
        // Only the directives the pinned module's Caddyfile parser knows (checked against its caddyfile.go): anything else is an error at `caddy validate`.
        const known = new Set(['rate_limit', 'zone', 'key', 'events', 'window', 'match', 'path', 'query']);
        const used = ratelimit
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith('#') && line !== '}')
            .map((line) => line.split(/\s+/)[0]);
        for (const word of used) expect(known.has(word), `unexpected directive ${word}`).toBe(true);
    });

    it('is checked by a script that sends 31 requests and expects the 31st to be a 429', () => {
        expect(smoke).toContain('docker build -f deploy/caddy/Dockerfile');
        expect(smoke).toMatch(/seq 1 31/);
        expect(smoke).toMatch(/codes\[30\]/);
        expect(smoke).toMatch(/caddy list-modules \| grep -q rate_limit/);
        expect(smoke).toMatch(/caddy validate --config \/etc\/caddy\/Caddyfile/);
        // The count in the script, the file and the issue must move together.
        expect(smoke).toMatch(/first 30 sign-in POSTs/);
    });
});
