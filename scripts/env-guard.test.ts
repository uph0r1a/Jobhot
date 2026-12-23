import { describe, expect, it } from 'vitest';
import { checkPublicEnv, collectPublicVars, parseEnvFile } from './env-guard';

describe('env guard (VER-04)', () => {
    it('accepts the public settings the app really uses', () => {
        expect(checkPublicEnv({ VITE_API_BASE: 'https://api.example.com/api/v1' })).toEqual([]);
        expect(checkPublicEnv({ VITE_API_BASE: '/api/v1' })).toEqual([]);
        expect(checkPublicEnv({})).toEqual([]);
        expect(checkPublicEnv({ VITE_API_BASE: '   ' })).toEqual([]);
    });

    it('ignores variables the bundle never sees', () => {
        expect(checkPublicEnv({ JWT_SECRET: 'x', DATABASE_PASSWORD: 'x', PRODUCTION_API_ORIGINS: 'https://jobhot.example' })).toEqual([]);
    });

    it('refuses a VITE_ variable whose name says it is a secret', () => {
        for (const name of [
            'VITE_JWT_SECRET',
            'VITE_DB_PASSWORD',
            'VITE_SMTP_PASSWD',
            'VITE_ADMIN_TOKEN',
            'VITE_STRIPE_API_KEY',
            'VITE_PRIVATE_KEY',
            'VITE_AWS_ACCESS_KEY',
            'VITE_SECURITY__HASH_KEY',
        ]) {
            const problems = checkPublicEnv({ [name]: 'abc' });
            expect(problems, name).toHaveLength(1);
            expect(problems[0]).toContain(name);
        }
    });

    it('refuses values that look like credentials even under an innocent name', () => {
        const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.c2lnbmF0dXJl';
        expect(checkPublicEnv({ VITE_SETTING: jwt })[0]).toContain('JWT');
        expect(checkPublicEnv({ VITE_SETTING: '-----BEGIN RSA PRIVATE KEY-----\nabc' })[0]).toContain('private key');
        expect(checkPublicEnv({ VITE_SETTING: 'mysql://root:hunter2@db:3306/jobhot' })[0]).toContain('password');
        expect(checkPublicEnv({ VITE_SETTING: 'Server=db;Database=jobhot;Password=hunter2;' })[0]).toContain('connection string');
    });

    it('lets a named public exception through, and only that one', () => {
        expect(checkPublicEnv({ VITE_RECAPTCHA_SITE_KEY: 'public' })).toEqual([]);
        expect(checkPublicEnv({ VITE_PUBLIC_API_KEY: 'public' }, ['VITE_PUBLIC_API_KEY'])).toEqual([]);
        expect(checkPublicEnv({ VITE_PUBLIC_API_KEY: 'public', VITE_OTHER_TOKEN: 'x' }, ['VITE_PUBLIC_API_KEY'])).toHaveLength(1);
    });

    it('requires the API addresses to be a relative path or a clean absolute http(s) URL', () => {
        expect(checkPublicEnv({ VITE_API_BASE: 'api.example.com/api/v1' })[0]).toContain('relative path');
        expect(checkPublicEnv({ VITE_API_BASE: '//evil.example/api' })[0]).toContain('relative path');
        expect(checkPublicEnv({ VITE_API_BASE: 'ftp://api.example.com' })[0]).toContain('relative path');
        expect(checkPublicEnv({ VITE_API_BASE: 'https://user:pw@api.example.com/index.php' }).length).toBeGreaterThan(0);
    });

    it('reads VITE_ variables from .env files, with the process environment winning', () => {
        const files = {
            '.env': 'VITE_API_BASE=/api/v1\nSECRET=never-read\n# comment\nexport VITE_A="quoted value"\nVITE_B=plain # trailing',
            '.env.local': 'VITE_API_BASE=https://staging.example/api/v1',
        };
        const vars = collectPublicVars({ VITE_API_BASE: 'https://prod.example/api/v1', PATH: '/bin' }, (path) => (files as any)[path] ?? '');
        expect(vars).toEqual({ VITE_API_BASE: 'https://prod.example/api/v1', VITE_A: 'quoted value', VITE_B: 'plain' });
    });

    it('parses .env text', () => {
        expect(parseEnvFile('VITE_X=1\r\nVITE_Y = two \nOTHER=3')).toEqual({ VITE_X: '1', VITE_Y: 'two' });
    });
});
