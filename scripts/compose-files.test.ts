import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// DEP-03: the compose files keep the promises written in the header of deploy/docker-compose.yml. `docker compose config` resolves the file exactly as Compose does
// (interpolation, merges), so the checks read its output. Skipped when there is no `docker compose` on the machine (CI has one).

const root = process.cwd();
const hasCompose = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' }).status === 0;
const env = {
    SITE_ADDRESS: 'jobhot.test',
    MARIADB_ROOT_PASSWORD: 'r',
    MARIADB_USER: 'u',
    MARIADB_PASSWORD: 'p',
    ConnectionStrings__JobHot: 'Server=db;Database=jobhot;User ID=u;Password=p',
    Security__HashKey: 'k',
    Email__Smtp__Host: 'h',
    Email__Smtp__User: 'u',
    Email__Smtp__Password: 'p',
    Email__Smtp__FromAddress: 'a@b.test',
    Email__Smtp__SiteUrl: 'https://b.test',
    JOBHOT_TAG: 't1',
};
const run = (files: any[], extraEnv = env) =>
    spawnSync('docker', ['compose', ...files.flatMap((f: any) => ['-f', f]), 'config', '--format', 'json'], { cwd: root, env: { PATH: process.env.PATH, ...extraEnv }, encoding: 'utf8' });
const load = (files: string[]) => JSON.parse(run(files).stdout);

describe.skipIf(!hasCompose)('deploy/docker-compose.yml', () => {
    const prod = hasCompose ? load(['deploy/docker-compose.yml']) : {};
    const svc = prod.services ?? {};

    it('has the four services', () => expect(Object.keys(svc).sort()).toEqual(['api', 'db', 'migrate', 'proxy']));

    it('publishes only 80 and 443 of the proxy: the database and the API publish nothing', () => {
        expect(svc.db.ports ?? []).toEqual([]);
        expect(svc.api.ports ?? []).toEqual([]);
        expect(svc.migrate.ports ?? []).toEqual([]);
        expect(svc.proxy.ports.map((p: { published: any }) => Number(p.published)).sort((a: number, b: number) => a - b)).toEqual([80, 443, 443]);
    });

    it('restarts the long-running services and not the one-shot migrate', () => {
        for (const name of ['db', 'api', 'proxy']) expect(svc[name].restart, name).toBe('unless-stopped');
        expect(svc.migrate.restart).toBe('no');
    });

    it("gives db and proxy a healthcheck (the API has the image's own)", () => {
        for (const name of ['db', 'proxy']) expect(svc[name].healthcheck?.test, name).toBeTruthy();
    });

    it('orders the start: db healthy, then migrate done, then the API, then the proxy', () => {
        expect(svc.migrate.depends_on.db.condition).toBe('service_healthy');
        expect(svc.api.depends_on.db.condition).toBe('service_healthy');
        expect(svc.api.depends_on.migrate.condition).toBe('service_completed_successfully');
        expect(svc.proxy.depends_on.api.condition).toBe('service_healthy');
    });

    it('uses the tag ops.sh sets for the API and the proxy', () => {
        expect(svc.api.image).toMatch(/jobhot-api:t1$/);
        expect(svc.proxy.image).toMatch(/jobhot-web:t1$/);
    });

    it('keeps data on named volumes: database, uploaded files, key ring, certificates', () => {
        expect(Object.keys(prod.volumes).sort()).toEqual(['api-files', 'api-keys', 'caddy-config', 'caddy-data', 'db-data']);
        const target = (s: { volumes: any[] }, t: string) => s.volumes.find((v: { target: any }) => v.target === t)?.type;
        expect(target(svc.db, '/var/lib/mysql')).toBe('volume');
        expect(target(svc.api, '/var/lib/jobhot/files')).toBe('volume');
        expect(target(svc.api, '/var/lib/jobhot/keys')).toBe('volume');
        expect(target(svc.proxy, '/data')).toBe('volume');
    });

    it('points the API settings at those volumes (Storage__Path, DataProtection__KeysPath) and runs it as Production', () => {
        expect(svc.api.environment.Storage__Path).toBe('/var/lib/jobhot/files');
        expect(svc.api.environment.DataProtection__KeysPath).toBe('/var/lib/jobhot/keys');
        expect(svc.api.environment.ASPNETCORE_ENVIRONMENT).toBe('Production');
    });

    it('does not hand the root password to the API or the proxy', () => {
        expect(Object.keys(svc.api.environment)).not.toContain('MARIADB_ROOT_PASSWORD');
        expect(Object.keys(svc.proxy.environment)).not.toContain('MARIADB_ROOT_PASSWORD');
        expect(JSON.stringify(svc.api.environment)).not.toContain('"r"');
    });

    it("creates the API's database account in migrate, not in the db image (which would give it all rights), and keeps root away from the API (DEP-06)", () => {
        expect(svc.migrate.environment.MARIADB_USER).toBe('u');
        expect(svc.migrate.environment.MARIADB_PASSWORD).toBe('p');
        expect(Object.keys(svc.db.environment)).not.toContain('MARIADB_USER');
        expect(Object.keys(svc.db.environment)).not.toContain('MARIADB_PASSWORD');
        expect(Object.keys(svc.api.environment)).not.toContain('MARIADB_ROOT_PASSWORD');
    });

    it('limits memory on every long-running service', () => {
        for (const name of ['db', 'api', 'proxy']) expect(Number(svc[name].mem_limit), name).toBeGreaterThan(0);
    });

    it('makes the API believe forwarded headers only from the compose network', () => {
        const subnet = prod.networks.internal.ipam.config[0].subnet;
        expect(svc.api.environment.ForwardedHeaders__KnownNetworks__0).toBe(subnet);
        expect(svc.api.environment.ForwardedHeaders__Enabled).toBe('true');
    });

    it('routes the proxy to the API by service name', () => expect(svc.proxy.environment.API_UPSTREAM).toBe('api:8080'));

    it('refuses to start when a required value is missing, and names it', () => {
        for (const key of ['SITE_ADDRESS', 'MARIADB_ROOT_PASSWORD', 'MARIADB_USER', 'MARIADB_PASSWORD', 'ConnectionStrings__JobHot', 'Security__HashKey', 'Email__Smtp__Password', 'JOBHOT_TAG']) {
            const without = Object.fromEntries(Object.entries(env).filter(([name]) => name !== key));
            const r = run(['deploy/docker-compose.yml'], without as any);
            expect(r.status, key).not.toBe(0);
            expect(r.stderr, key).toContain(key);
        }
    });

    it('sets only variables the API reads (every API__ name is in .env.example)', () => {
        const example = readFileSync(`${root}/.env.example`, 'utf8');
        for (const key of Object.keys(svc.api.environment).filter((k) => k.includes('__'))) expect(example, key).toContain(key.replace(/__0$/, '__0'));
    });
});

describe.skipIf(!hasCompose)('deploy/docker-compose.dev.yml', () => {
    it('publishes the database only on 127.0.0.1 and adds Mailpit', () => {
        const dev = load(['deploy/docker-compose.yml', 'deploy/docker-compose.dev.yml']);
        for (const name of ['db', 'mailpit', 'proxy']) for (const p of dev.services[name].ports) expect(p.host_ip, name).toBe('127.0.0.1');
        expect(dev.services.api.build).toBeTruthy();
        expect(dev.services.api.ports ?? []).toEqual([]);
    });
});

describe.skipIf(!hasCompose)('deploy/docker-compose.staging.yml (DEP-15)', () => {
    const files = ['deploy/docker-compose.yml', 'deploy/docker-compose.staging.yml'];
    const staging = hasCompose ? load(files) : { services: {} };
    const svc = staging.services;

    it('is production plus Mailpit: the same four services and the same images', () => {
        expect(Object.keys(svc).sort()).toEqual(['api', 'db', 'mailpit', 'migrate', 'proxy']);
        expect(svc.api.image).toMatch(/jobhot-api:t1$/);
        expect(svc.proxy.image).toMatch(/jobhot-web:t1$/);
    });

    it('sends the API mail to Mailpit even when the env file names a real mail server', () => {
        const real = { ...env, Email__Smtp__Host: 'smtp.mailgun.org' };
        const resolved = JSON.parse(run(files, real).stdout).services.api.environment;
        expect(resolved).toMatchObject({ Email__Smtp__Host: 'mailpit', Email__Smtp__Port: '1025', Email__Smtp__EnableSsl: 'false', ASPNETCORE_ENVIRONMENT: 'Staging' });
    });

    it('still orders the start: the API waits for the database, the migration and the mail sink', () => {
        expect(svc.api.depends_on.db.condition).toBe('service_healthy');
        expect(svc.api.depends_on.migrate.condition).toBe('service_completed_successfully');
        expect(svc.api.depends_on.mailpit.condition).toBe('service_healthy');
    });

    it('publishes only 80/443 of the proxy and the inbox on loopback', () => {
        expect(svc.db.ports ?? []).toEqual([]);
        expect(svc.api.ports ?? []).toEqual([]);
        expect(svc.mailpit.ports.map((p: { host_ip: any; published: any }) => `${p.host_ip}:${p.published}`)).toEqual(['127.0.0.1:8025']);
        expect(svc.proxy.ports.map((p: { published: any }) => Number(p.published)).sort((x: number, y: number) => x - y)).toEqual([80, 443, 443]);
    });
});

describe('deploy/migrate', () => {
    it('schema.sql is what scripts/production-schema.ts prints (regenerate: node scripts/production-schema.ts > deploy/migrate/schema.sql)', () => {
        const generated = execFileSync('npx', ['--no-install', 'tsx', 'scripts/production-schema.ts'], { cwd: root, encoding: 'utf8' });
        expect(readFileSync(`${root}/deploy/migrate/schema.sql`, 'utf8')).toBe(generated);
    });
});
