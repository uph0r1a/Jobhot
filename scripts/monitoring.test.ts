import { PathOrFileDescriptor } from 'fs';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// DEP-10: health, logs, alerts and maintenance mode stay wired. Compose is resolved by `docker compose config` (skipped without it), the rest is read as text.
const root = process.cwd();
const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');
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
    MAINTENANCE_DIR: '/srv/state/maintenance-prod',
};

describe.skipIf(!hasCompose)('deploy/docker-compose.yml', () => {
    const r = hasCompose
        ? spawnSync('docker', ['compose', '-f', 'deploy/docker-compose.yml', 'config', '--format', 'json'], { cwd: root, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' })
        : { stdout: '{}' };
    const svc = JSON.parse(r.stdout).services ?? {};

    it('the proxy sees the maintenance folder read-only, and nothing else of the host', () => {
        const m = svc.proxy.volumes.find((v: { target: string }) => v.target === '/maintenance');
        expect(m, 'no /maintenance mount').toBeTruthy();
        expect(m.read_only).toBe(true);
        expect(m.source).toBe('/srv/state/maintenance-prod');
        expect(svc.proxy.volumes.filter((v: { type: string }) => v.type === 'bind').map((v: { target: any }) => v.target)).toEqual(['/maintenance']);
    });
    it('the logs of every long-running service rotate, so they cannot fill the disk', () => {
        for (const n of ['db', 'api', 'proxy']) expect(svc[n].logging.options['max-size'], n).toBeTruthy();
    });
});

describe('deploy/Caddyfile', () => {
    const c = read('deploy/Caddyfile');
    const at = (needle: string | undefined) => {
        const i = c.indexOf(needle!);
        expect(i, needle).toBeGreaterThan(-1);
        return i;
    };
    it('serves maintenance first, then /healthz, then hides the rest of /health/*', () => {
        expect(at('handle @maintenance')).toBeLessThan(at('handle /healthz'));
        expect(at('handle /healthz')).toBeLessThan(at('handle /health/*'));
        expect(at('handle /health/*')).toBeLessThan(at('handle /api/*'));
    });
    it('maintenance answers 503 with Retry-After, no caching and its own narrow CSP', () => {
        const h = c.slice(at('handle @maintenance'), at('handle /healthz'));
        for (const needle of ['status 503', 'Retry-After', 'no-store', "default-src 'none'", 'rewrite * /maintenance.html']) expect(h, needle).toContain(needle);
        expect(h).not.toContain('script-src');
        expect(c).toMatch(/@maintenance file \{\s+root \{\$MAINTENANCE_DIR:\/maintenance\}\s+try_files \/on/);
    });
    it('/healthz is the API readiness check and nothing wider', () => {
        const h = c.slice(at('handle /healthz'), at('handle /health/*'));
        expect(h).toMatch(/rewrite \* \/health\/ready\s/);
        expect(h).toContain('reverse_proxy');
        expect(c).not.toMatch(/handle \/health\*?\s*\{\s*reverse_proxy/);
    });
    it('the access log is JSON on stdout, with addresses masked and every header dropped', () => {
        const l = c.slice(at('	log {'), at('	import site_headers main'));
        for (const needle of ['output stdout', 'wrap json', 'request>remote_ip ip_mask', 'ipv4 24', 'ipv6 56', 'request>client_ip ip_mask', 'request>headers delete', 'resp_headers delete'])
            expect(l, needle).toContain(needle);
    });
});

describe('API logging', () => {
    it('writes one JSON object per line, in UTC, by default; Development stays readable', () => {
        const prod = JSON.parse(read('backend/src/JobHot.Api/appsettings.json')).Logging.Console;
        expect(prod.FormatterName).toBe('json');
        expect(prod.FormatterOptions.UseUtcTimestamp).toBe(true);
        expect(JSON.parse(read('backend/src/JobHot.Api/appsettings.Development.json')).Logging.Console.FormatterName).toBe('simple');
    });
});

describe('images and files', () => {
    it('both Caddy images carry the maintenance page', () => {
        for (const f of ['Dockerfile', 'deploy/caddy/Dockerfile']) expect(read(f), f).toContain('COPY deploy/maintenance.html /etc/caddy/maintenance.html');
    });
    it('the maintenance page needs nothing from outside: no script, no link, no image, no font', () => {
        const h = read('deploy/maintenance.html');
        const body = h.replace(/<!--[\s\S]*?-->/g, '');
        expect(body).not.toMatch(/<script|<link|<img|<iframe|src=|@import|url\(/i);
        expect(body).toContain('bảo trì');
        expect(body).toContain('maintenance');
    });
    it('the monitor runs from a timer every 5 minutes as an unprivileged unit', () => {
        const s = read('deploy/systemd/jobhot-monitor.service');
        const t = read('deploy/systemd/jobhot-monitor.timer');
        expect(s).toContain('ExecStart=/usr/bin/bash /opt/jobhot/deploy/monitor.sh');
        expect(s).toMatch(/^NoNewPrivileges=true$/m);
        expect(s).toMatch(/^User=deploy$/m);
        expect(t).toMatch(/^OnUnitActiveSec=5min$/m);
    });
    it('the monitor refuses a settings file others can read, and the example says mode 600', () => {
        expect(read('deploy/monitor.sh')).toContain('chmod 600');
        expect(read('deploy/monitor.env.example')).toContain('install -m 600');
    });
    it('the make targets exist', () => {
        const m = read('Makefile');
        for (const t of ['maintenance', 'monitor', 'monitor-test']) expect(m, t).toMatch(new RegExp(`^${t}:`, 'm'));
    });
    it('the guide names only files that exist', () => {
        const doc = read('docs/monitoring.md');
        const paths = new Set([...doc.matchAll(/`((?:deploy|scripts|docs|backend|\.github)\/[A-Za-z0-9_./-]+?)`/g)].map((m) => m[1].replace(/[.,:;]+$/, '')));
        expect(paths.size).toBeGreaterThan(8);
        for (const p of paths) if (!p.includes('<')) expect(existsSync(p), p).toBe(true);
        expect(read('docs/deploy.md')).toContain('docs/monitoring.md');
    });
});

describe('alert scripts', () => {
    const run = (script: string, extraEnv: NodeJS.ProcessEnv | undefined, args: string[]) => {
        const dir = mkdtempSync(join(tmpdir(), 'alert-'));
        writeFileSync(join(dir, 'curl'), `#!/usr/bin/env bash\necho "ARGS: $*" >> "${dir}/log"\necho "STDIN: $(cat)" >> "${dir}/log"\n`);
        chmodSync(join(dir, 'curl'), 0o755);
        const r = spawnSync('bash', [script, ...args], { cwd: root, env: { PATH: `${dir}:${process.env.PATH}`, ...extraEnv }, encoding: 'utf8' });
        return { ...r, log: existsSync(join(dir, 'log')) ? readFileSync(join(dir, 'log'), 'utf8') : '' };
    };
    it('ntfy: the message is the body, the topic and token never appear in the arguments', () => {
        const r = run('scripts/alert-ntfy.sh', { NTFY_URL: 'https://ntfy.sh/secret-topic-123', NTFY_TOKEN: 'tk_secret' }, ['PROBLEM: the site is down']);
        expect(r.status, r.stderr).toBe(0);
        const args = r.log.split('\n').find((l) => l.startsWith('ARGS:')) ?? '';
        const stdin = r.log.slice(r.log.indexOf('STDIN:'));
        expect(args).toContain('--data-binary PROBLEM: the site is down');
        expect(args).not.toMatch(/secret-topic-123|tk_secret/);
        expect(stdin).toContain('secret-topic-123');
    });
    it('ntfy: refuses an address that is not https, and an empty message', () => {
        expect(run('scripts/alert-ntfy.sh', { NTFY_URL: 'http://ntfy.sh/x' }, ['m']).status).toBe(2);
        expect(run('scripts/alert-ntfy.sh', { NTFY_URL: 'https://ntfy.sh/x' }, ['']).status).toBe(2);
    });
    it('telegram: the bot token goes on stdin, never into the arguments', () => {
        const r = run('scripts/alert-telegram.sh', { TELEGRAM_BOT_TOKEN: '123456:ABC-def_ghi', TELEGRAM_CHAT_ID: '42' }, ['PROBLEM: disk "95%"\nsecond line']);
        expect(r.status, r.stderr).toBe(0);
        const args = r.log.split('\n').find((l) => l.startsWith('ARGS:')) ?? '';
        const stdin = r.log.slice(r.log.indexOf('STDIN:'));
        expect(args).not.toContain('123456:ABC');
        expect(args).toContain('chat_id=42');
        expect(stdin).toContain('api.telegram.org/bot123456:ABC-def_ghi/sendMessage');
    });
    it('telegram: refuses a missing or malformed token', () => {
        expect(run('scripts/alert-telegram.sh', { TELEGRAM_CHAT_ID: '42' }, ['m']).status).toBe(2);
        expect(run('scripts/alert-telegram.sh', { TELEGRAM_BOT_TOKEN: 'nope', TELEGRAM_CHAT_ID: '42' }, ['m']).status).toBe(2);
    });
});
