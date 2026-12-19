import { describe, expect, it } from 'vitest';
import { checkVercelProxy } from './vercel-proxy-guard.mjs';

const secret = 'a'.repeat(32);
const good = { VERCEL: '1', API_ORIGIN: 'https://api.jobhot.example', ORIGIN_SECRET: secret };

describe('vercel proxy guard (VER-03)', () => {
    it('does nothing outside a Vercel build', () => {
        expect(checkVercelProxy({})).toEqual([]);
        expect(checkVercelProxy({ API_ORIGIN: 'nonsense' })).toEqual([]);
    });

    it('accepts a proper origin and secret', () => {
        expect(checkVercelProxy(good)).toEqual([]);
        expect(checkVercelProxy({ ...good, API_ORIGIN: 'https://api.jobhot.example:8443' })).toEqual([]);
    });

    it('requires both variables, because Vercel leaves an unset ${VAR} as literal text', () => {
        expect(checkVercelProxy({ VERCEL: '1' })).toHaveLength(2);
        expect(checkVercelProxy({ ...good, API_ORIGIN: '' })[0]).toContain('API_ORIGIN is not set');
        expect(checkVercelProxy({ ...good, ORIGIN_SECRET: 'short' })[0]).toContain('ORIGIN_SECRET must be at least 32');
    });

    it.each([
        ['http://api.jobhot.example', 'must be https'],
        ['https://api.jobhot.example/', 'origin only'],
        ['https://api.jobhot.example/api', 'origin only'],
        ['https://api.jobhot.example?x=1', 'origin only'],
        ['https://user:pw@api.jobhot.example', 'credentials'],
        ['not a url', 'not a valid URL'],
        ['https://localhost', 'local or private'],
        ['https://127.0.0.1:8082', 'local or private'],
        ['https://10.0.0.5', 'local or private'],
        ['https://172.20.1.1', 'local or private'],
        ['https://192.168.1.10', 'local or private'],
    ])('rejects API_ORIGIN %s', (value, message) => {
        expect(checkVercelProxy({ ...good, API_ORIGIN: value }).join(' ')).toContain(message);
    });

    it('does not treat a public address that merely starts with 172 or 10 as private', () => {
        expect(checkVercelProxy({ ...good, API_ORIGIN: 'https://172.32.0.1' })).toEqual([]);
        expect(checkVercelProxy({ ...good, API_ORIGIN: 'https://api10.jobhot.example' })).toEqual([]);
    });
});
