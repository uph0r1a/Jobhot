import { afterEach, describe, expect, it, vi } from 'vitest';

// VER-02 / VER-03: the same build must work (a) same-origin through a proxy (the setting unset: a relative path) and (b) split-origin on a
// custom domain (the setting absolute, e.g. app.example.com -> api.example.com). config.ts reads import.meta.env once at import time,
// so each case stubs the environment and re-imports the module.
const load = async (env: Record<string, string>) => {
    vi.resetModules();
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    return import('./config');
};

afterEach(() => {
    vi.unstubAllEnvs();
});

describe('config', () => {
    it('uses same-origin relative paths when nothing is set (proxy or Caddy in front)', async () => {
        const { REST_URL } = await load({ VITE_API_BASE: '' });
        expect(REST_URL).toBe('/api/v1');
    });

    it('uses the absolute API addresses of a split-origin deployment', async () => {
        const { REST_URL } = await load({ VITE_API_BASE: 'https://api.example.com/api/v1' });
        expect(REST_URL).toBe('https://api.example.com/api/v1');
    });

    it('trims whitespace and trailing slashes, so `${REST_URL}/path` never contains "//"', async () => {
        const { REST_URL } = await load({ VITE_API_BASE: '  https://api.example.com/api/v1///  ' });
        expect(REST_URL).toBe('https://api.example.com/api/v1');
        expect(`${REST_URL}/employer/jobs`).toBe('https://api.example.com/api/v1/employer/jobs');
    });

    it('treats a value that is only slashes or spaces as unset', async () => {
        const { REST_URL } = await load({ VITE_API_BASE: ' / ' });
        expect(REST_URL).toBe('/api/v1');
    });
});
