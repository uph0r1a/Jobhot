import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { config, CLIENT_PATHS as VERCEL_PATHS } from '../vercel';
import { CLIENT_PATHS } from '../src/routes/paths';

const routesSource = readFileSync('src/routes/index.tsx', 'utf8');
const caddyfile = readFileSync('deploy/Caddyfile', 'utf8');

describe('client paths (UI-14)', () => {
    it('are exactly the paths in routes/index.tsx, without the catch-all', () => {
        const declared = [...routesSource.matchAll(/<Route path="([^"]+)"/g)].map((match) => match[1]).filter((path) => path !== '*');
        expect([...new Set(declared)].sort()).toEqual([...CLIENT_PATHS].sort());
    });

    it('are the same list in vercel.ts', () => {
        expect([...VERCEL_PATHS].sort()).toEqual([...CLIENT_PATHS].sort());
    });

    it('are all in the Caddyfile @client matcher, and it names nothing else', () => {
        const line = caddyfile.split('\n').find((text) => text.includes('@client path_regexp')) ?? '';
        const names = (/\(\?:\/\|\/\(\?:([^)]+)\)/.exec(line)?.[1] ?? '').split('|');
        const expected = CLIENT_PATHS.filter((path) => path !== '/' && !path.includes(':')).map((path) => path.slice(1));
        expect([...names].sort()).toEqual([...expected].sort());
        expect(line).toContain('/jobs/[^/]+/?');
        expect(line).toContain('/viec-lam/[^/]+/?');
        expect(line).toContain('/companies/[^/]+/?');
    });

    it('the Caddyfile serves the shell as 404 for page addresses only, never for the API or assets', () => {
        const block = caddyfile.slice(caddyfile.indexOf('handle_errors'));
        expect(block).toContain('{err.status_code} == 404');
        expect(block).toContain('not path /api/* /assets/* /server/*');
        expect(block).toContain('rewrite * /404.html');
    });

    it('vercel.ts ends with a 404 route that serves 404.html', () => {
        const last = config.routes[config.routes.length - 1];
        expect(last).toMatchObject({ status: 404, dest: '/404.html' });
    });
});
