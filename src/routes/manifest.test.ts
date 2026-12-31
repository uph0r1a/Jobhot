import { describe, expect, it } from 'vitest';
import { canOpen, hidesTabBar, homePathFor, rolesFor, ROUTES, type RoutePath, type RouteRule } from './manifest';

const paths = Object.keys(ROUTES) as RoutePath[];

describe('route manifest (DES-05)', () => {
    it('says who may open each page', () => {
        expect(rolesFor('/jobs')).toBeNull();
        expect(rolesFor('/saved')).toEqual(['user']);
        expect(rolesFor('/messages')).toEqual(['user', 'employer']);
        expect(rolesFor('/employer')).toEqual(['employer']);
        expect(rolesFor('/admin')).toEqual(['admin']);
    });

    it('lets a visitor follow a link to a signed-in page (sign-in leads back), but never offers one to the wrong role', () => {
        expect(canOpen('/saved', null)).toBe(true);
        expect(canOpen('/saved', 'employer')).toBe(false);
        expect(canOpen('/messages', 'admin')).toBe(false);
        expect(canOpen('/login', null)).toBe(true);
        expect(canOpen('/login', 'user')).toBe(false);
    });

    it('gives every role a home it can open', () => {
        for (const role of ['user', 'employer', 'admin'] as const) expect(canOpen(homePathFor(role), role)).toBe(true);
    });

    it('redirects only to pages that exist', () => {
        for (const path of paths) {
            const rule: RouteRule = ROUTES[path];
            if (rule.redirectTo) expect(paths).toContain(rule.redirectTo);
        }
    });

    it('hides the tab bar where a page has its own bottom bar', () => {
        expect(hidesTabBar('/messages')).toBe(true);
        expect(hidesTabBar('/jobs/12')).toBe(true);
        expect(hidesTabBar('/jobs')).toBe(false);
    });
});
