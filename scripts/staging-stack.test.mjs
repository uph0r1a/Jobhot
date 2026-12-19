import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// DEP-15: staging is production's compose file plus deploy/docker-compose.staging.yml. These checks read the text, so they run without Docker; the
// resolved-config checks live in scripts/compose-files.test.mjs (they need `docker compose`).
const staging = readFileSync('deploy/docker-compose.staging.yml', 'utf8');
const ops = readFileSync('deploy/ops.sh', 'utf8');

describe('deploy/docker-compose.staging.yml (DEP-15)', () => {
    it('runs the API as Staging, not Development (the start-up checks stay on) and not Production', () => {
        expect(staging).toMatch(/ASPNETCORE_ENVIRONMENT: Staging/);
        expect(staging).not.toMatch(/ASPNETCORE_ENVIRONMENT: (Development|Production)/);
    });

    it('forces the API to send mail to the Mailpit container, over the internal network, without TLS', () => {
        expect(staging).toMatch(/Email__Smtp__Host: mailpit\n/);
        expect(staging).toMatch(/Email__Smtp__Port: '1025'/);
        expect(staging).toMatch(/Email__Smtp__EnableSsl: 'false'/);
        expect(staging).toMatch(/mailpit:\n\s+condition: service_healthy/);
    });

    it('publishes nothing but the inbox, and only on 127.0.0.1; the SMTP port is not published', () => {
        const ports = [...staging.matchAll(/^\s+- '([^']*:\d+)'$/gm)].map((m) => m[1]);
        expect(ports).toEqual(['127.0.0.1:8025:8025']);
    });

    it('limits Mailpit and gives it a health check', () => {
        expect(staging).toMatch(/mem_limit: 128m/);
        expect(staging).toMatch(/readyz/);
        expect(staging).toMatch(/networks: \[internal\]/);
    });

    it('does not carry a secret value', () => {
        expect(staging).not.toMatch(/(PASSWORD|HASHKEY|SECRET)\w*:\s*['"]?[A-Za-z0-9+/=]{12,}/i);
    });
});

describe('deploy/ops.sh staging guards (DEP-15)', () => {
    it('requires the override and refuses a staging env file that shares a secret, domain or connection string with prod.env', () => {
        expect(ops).toMatch(/fake-mail override/);
        expect(ops).toMatch(/shares a value with/);
        expect(ops).toMatch(/SITE_ADDRESS/);
    });

    it('names the settings it refuses, never their values', () => {
        expect(ops).toMatch(/print \$1\}/);
        expect(ops).not.toMatch(/shares a value with[^\n]*\$\{?shared_values/);
    });
});
