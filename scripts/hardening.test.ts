import { PathOrFileDescriptor } from 'fs';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// DEP-12: the hardening written in the repository stays written. Compose is resolved by `docker compose config` (skipped without it; CI has it), the rest is read as text.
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
};
const load = (files: any[]) => {
    const r = spawnSync('docker', ['compose', ...files.flatMap((f: any) => ['-f', f]), 'config', '--format', 'json'], { cwd: root, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
    return JSON.parse(r.stdout);
};

describe.skipIf(!hasCompose)('containers (deploy/docker-compose.yml)', () => {
    const svc = hasCompose ? load(['deploy/docker-compose.yml']).services : {};
    const staging = hasCompose ? load(['deploy/docker-compose.yml', 'deploy/docker-compose.staging.yml']).services : {};

    it('every service drops ALL capabilities and cannot gain privileges', () => {
        for (const [name, s] of Object.entries({ ...svc, mailpit: staging.mailpit })) {
            expect((s as any).cap_drop, name).toEqual(['ALL']);
            expect((s as any).security_opt, name).toContain('no-new-privileges:true');
        }
    });

    it('adds back only the capabilities each service needs, and the API none', () => {
        expect(svc.api.cap_add ?? []).toEqual([]);
        expect(svc.proxy.cap_add).toEqual(['NET_BIND_SERVICE']);
        expect([...svc.db.cap_add].sort()).toEqual(['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETGID', 'SETUID']);
        expect(svc.migrate.cap_add).toEqual(['DAC_READ_SEARCH']);
        expect(staging.mailpit.cap_add ?? []).toEqual([]);
    });

    it('the API, the proxy and the one-shot migrate have a read-only root filesystem with a tmpfs /tmp', () => {
        for (const name of ['api', 'proxy', 'migrate']) {
            expect(svc[name].read_only, name).toBe(true);
            expect(JSON.stringify(svc[name].tmpfs), name).toContain('/tmp');
        }
        expect(staging.mailpit.read_only).toBe(true);
    });

    it('limits processes and rotates logs on every long-running service', () => {
        for (const name of ['db', 'api', 'proxy']) {
            expect(Number(svc[name].pids_limit), name).toBeGreaterThan(0);
            expect(svc[name].logging?.options?.['max-size'], name).toBeTruthy();
            expect(svc[name].logging?.options?.['max-file'], name).toBeTruthy();
        }
    });

    it('no service is privileged, shares the host network or pid space, mounts the Docker socket or runs as root by choice', () => {
        for (const [name, s] of Object.entries({ ...svc, mailpit: staging.mailpit })) {
            expect((s as any).privileged, name).toBeFalsy();
            expect((s as any).network_mode, name).toBeFalsy();
            expect((s as any).pid, name).toBeFalsy();
            expect((s as any).ipc, name).toBeFalsy();
            expect(JSON.stringify((s as any).volumes ?? []), name).not.toContain('docker.sock');
            expect(String((s as any).user ?? 'unset'), name).not.toMatch(/^(root|0)(:|$)/);
        }
    });

    it('only the proxy publishes ports to the world', () => {
        for (const name of ['db', 'api', 'migrate']) expect(svc[name].ports ?? [], name).toEqual([]);
        expect(staging.mailpit.ports.every((p: { host_ip: string }) => p.host_ip === '127.0.0.1')).toBe(true);
    });
});

describe('images', () => {
    it('the API image drops to a non-root user before it starts', () => {
        const d = read('backend/Dockerfile');
        expect(d).toMatch(/^USER \$APP_UID$/m);
        expect(d.indexOf('USER $APP_UID')).toBeGreaterThan(d.indexOf('AS runtime'));
    });
    it('the API image smoke test starts it read-only, without capabilities, and checks that', () => {
        const t = read('scripts/smoke-api-image.sh');
        for (const needle of ['--read-only', '--cap-drop ALL', 'no-new-privileges', 'ReadonlyRootfs', 'CapEff']) expect(t, needle).toContain(needle);
    });
});

describe('CI (least privilege and the image scan)', () => {
    const ci = read('.github/workflows/ci.yml');
    const weekly = read('.github/workflows/image-scan.yml');

    it('the workflows grant the token read access to contents and nothing else', () => {
        for (const wf of [ci, weekly]) {
            expect(wf).toMatch(/^permissions:\n {2}contents: read\n/m);
            expect(wf).not.toMatch(/:\s*(write|write-all|read-all)\b/);
        }
    });

    it('no checkout leaves the token in .git/config', () => {
        for (const wf of [ci, weekly]) {
            const uses = [...wf.matchAll(/uses: actions\/checkout@v4\n((?: {8}.*\n)*)/g)];
            expect(uses.length).toBeGreaterThan(0);
            for (const m of uses) expect(m[1], 'a checkout without persist-credentials: false').toContain('persist-credentials: false');
        }
    });

    it('has an image-scan job in CI and a weekly one, both running scripts/scan-images.sh', () => {
        expect(ci).toMatch(/^ {2}image-scan:/m);
        expect(ci).toContain('bash scripts/scan-images.sh');
        expect(weekly).toContain('bash scripts/scan-images.sh');
        expect(weekly).toMatch(/schedule:\n\s+- cron:/);
    });

    it('does not use the Trivy GitHub Actions (tags force-pushed to malicious commits in March 2026, GHSA-69fq-xp46-6x23)', () => {
        for (const text of [ci, weekly]) expect(text).not.toMatch(/uses:\s*aquasecurity\//);
    });

    it('scans with a pinned Trivy that is not one of the malicious versions', () => {
        const s = read('scripts/scan-images.sh');
        const pin = s.match(/TRIVY_IMAGE="\$\{TRIVY_IMAGE:-([^}]+)\}"/)?.[1] ?? '';
        expect(pin).toMatch(/:(\d+\.\d+\.\d+)$|@sha256:[0-9a-f]{64}/);
        expect(pin).not.toMatch(/:latest$/);
        expect(pin).not.toMatch(/:0\.69\.[456]$/);
        expect(s).toContain('--exit-code 1');
        expect(s).toContain('--ignore-unfixed');
        expect(s).toContain('--input');
        expect(s).not.toContain('docker.sock');
    });

    it('every exception in .trivyignore has an expiry date', () => {
        const lines = read('.trivyignore')
            .split('\n')
            .filter((l) => l.trim() && !l.trim().startsWith('#'));
        for (const l of lines) expect(l, l).toMatch(/ exp:\d{4}-\d{2}-\d{2}$/);
    });

    it('Dependabot watches the base images', () => {
        const d = read('.github/dependabot.yml');
        for (const dir of ['/', '/backend', '/deploy/caddy']) expect(d).toMatch(new RegExp(`package-ecosystem: docker\\n\\s+directory: ${dir}\\n`));
    });
});

describe('scripts/scan-images.sh against a stand-in docker', () => {
    const run = (extraEnv: NodeJS.ProcessEnv | undefined, trivyExit = 0) => {
        const dir = mkdtempSync(join(tmpdir(), 'scan-'));
        const log = join(dir, 'calls');
        writeFileSync(
            join(dir, 'docker'),
            `#!/usr/bin/env bash\necho "docker $*" >> "${log}"\ncase "$1" in\n  run) exit ${trivyExit} ;;\n  volume) [ "$2" = inspect ] && exit 1; exit 0 ;;\n  *) exit 0 ;;\nesac\n`,
        );
        chmodSync(join(dir, 'docker'), 0o755);
        const r = spawnSync('bash', ['scripts/scan-images.sh'], { cwd: root, env: { PATH: `${dir}:${process.env.PATH}`, ...extraEnv }, encoding: 'utf8' });
        return { ...r, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
    };

    it('builds the three images, pulls the database image, scans each saved tarball and passes when Trivy does', () => {
        const r = run({});
        expect(r.status, r.stderr).toBe(0);
        for (const n of ['jobhot-web:scan', 'jobhot-api:scan', 'jobhot-proxy:scan']) expect(r.calls).toContain(n);
        expect(r.calls).toContain('docker pull -q mariadb:10.11');
        expect(r.calls.match(/ image --input \/scan\/(web|api|proxy|db)\.tar /g)).toHaveLength(4);
        expect(r.calls).not.toContain('docker.sock');
    });

    it('fails when Trivy reports a finding', () => {
        const r = run({}, 1);
        expect(r.status).toBe(1);
        expect(r.stdout + r.stderr).toContain('FAIL  web');
    });

    it('refuses a scanner that is not pinned', () => {
        for (const image of ['ghcr.io/aquasecurity/trivy:latest', 'ghcr.io/aquasecurity/trivy', 'ghcr.io/aquasecurity/trivy:']) {
            const r = run({ TRIVY_IMAGE: image });
            expect(r.status, image).toBe(2);
            expect(r.calls, image).toBe('');
        }
    });
});

describe('the host script and the documents', () => {
    const host = read('deploy/harden-host.sh');
    it('sets every SSH value the docs promise', () => {
        for (const line of ['PermitRootLogin no', 'PasswordAuthentication no', 'KbdInteractiveAuthentication no', 'PubkeyAuthentication yes', 'AllowUsers']) expect(host).toContain(line);
        expect(host).toContain('00-jobhot-hardening.conf');
    });
    it('opens exactly SSH, 80/tcp, 443/tcp and 443/udp', () => {
        const allowed = [...host.matchAll(/ufw (?:allow|limit) "?([^"\s]+)/g)].map((m) => m[1]);
        expect(allowed.sort()).toEqual(['$p/tcp', '443/tcp', '443/udp', '80/tcp'].sort());
    });
    it('the deploy guide sends the reader to it, and the hardening guide names only files that exist', () => {
        expect(read('docs/deploy.md')).toContain('deploy/harden-host.sh');
        const doc = read('docs/server-hardening.md');
        const paths = new Set([...doc.matchAll(/`((?:deploy|scripts|docs|backend|\.github)\/[A-Za-z0-9_./-]+?)`/g)].map((m) => m[1].replace(/[.,:;]+$/, '')));
        expect(paths.size).toBeGreaterThan(8);
        for (const p of paths) if (!p.includes('<')) expect(existsSync(p), p).toBe(true);
    });
});
