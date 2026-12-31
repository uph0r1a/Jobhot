import { afterEach, describe, expect, it } from 'vitest';
import { keepReturnPath, safeReturnPath, takeReturnPath } from './returnTo';

afterEach(() => sessionStorage.clear());

describe('safeReturnPath (NEW-168)', () => {
    it('keeps an in-app path with its query and fragment', () => {
        expect(safeReturnPath('/jobs/7?a=1&b=2#apply')).toBe('/jobs/7?a=1&b=2#apply');
    });

    it.each([undefined, null, 7, '', 'jobs/7', 'https://evil.example/', '//evil.example/', '/\\evil.example/', '/\t/evil.example', '/a/..//evil.example', '/login', '/login?x=1', '/register'])(
        'refuses %j',
        (value) => {
            expect(safeReturnPath(value)).toBeUndefined();
        },
    );

    it('keeps a destination across a reload once, and forgets an older one when there is none', () => {
        keepReturnPath('/jobs/7?a=1');
        expect(takeReturnPath()).toBe('/jobs/7?a=1');
        expect(takeReturnPath()).toBeUndefined();

        keepReturnPath('/jobs/7');
        keepReturnPath(undefined);
        expect(takeReturnPath()).toBeUndefined();
    });
});
