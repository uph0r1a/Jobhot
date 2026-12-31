import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rolesFor, ROUTES, type RoutePath, type RouteRule } from '../src/routes/manifest';

describe('router and route manifest (DES-05)', () => {
    it('wraps every restricted route in its own rule, and writes no role list of its own', () => {
        const source = readFileSync('src/routes/index.tsx', 'utf8');
        for (const path of (Object.keys(ROUTES) as RoutePath[]).filter((item) => rolesFor(item))) {
            expect(source).toContain(`<Route path="${path}" element={guarded('${path}', `);
        }
        expect(source).not.toMatch(/allowedRoles=\{\[/);
    });
});

describe('router and route manifest (NEW-10)', () => {
    const source = readFileSync('src/routes/index.tsx', 'utf8');
    const routed = [...source.matchAll(/<Route path="([^"*]+)"/g)].map((match) => match[1] as RoutePath);
    const line = (path: string) => source.split('\n').find((text) => text.includes(`<Route path="${path}" `)) ?? '';

    it('routes exactly the addresses the manifest lists', () => {
        expect([...routed].sort()).toEqual(Object.keys(ROUTES).sort());
    });

    it('guards nothing that is public, and keeps the guest pages for guests', () => {
        for (const path of routed) {
            const { access, redirectTo } = ROUTES[path] as RouteRule;
            if (access === 'public') expect(line(path), path).not.toContain('guarded(');
            // "/" is public and additionally sends a signed-in person on, so it may use PublicRoute.
            if (access === 'guest') expect(line(path), path).toContain('<PublicRoute');
            if (redirectTo) expect(line(path), path).toContain(`ROUTES['${path}'].redirectTo`);
        }
    });
});
