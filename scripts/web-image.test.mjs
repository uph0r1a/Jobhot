// DEP-02: static checks of the web image's recipe. They cannot build the image (CI's `web-image` job does, with scripts/smoke-web-image.sh); they stop the
// mistakes a build would only reveal late: a secret baked in as a build argument, a copied path that does not exist, Node left in the runtime image,
// a `.dockerignore` that drops something the build needs or lets .env in.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findLeftovers } from './check-no-console.mjs';

const root = process.cwd();
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const dockerfile = read('Dockerfile');
const lines = dockerfile
    .replace(/\\\r?\n\s*/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
const stages = [];
for (const line of lines) {
    const from = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from) stages.push({ image: from[1], name: from[2], lines: [] });
    else if (stages.length > 0) stages.at(-1).lines.push(line);
}
const globalArgs = lines
    .slice(
        0,
        lines.findIndex((line) => /^FROM/i.test(line)),
    )
    .filter((line) => /^ARG/i.test(line));
const [build, web] = stages;

describe('the web image recipe (DEP-02)', () => {
    it('is multi-stage: a Node build stage, then a Caddy stage that is what runs', () => {
        expect(stages).toHaveLength(2);
        expect(build.name).toBe('build');
        expect(build.image).toMatch(/^node:\$\{NODE_VERSION\}-/);
        expect(web.image).toBe('${PROXY_IMAGE}');
    });

    it('pins its base images to versions, not to "latest"', () => {
        const defaults = Object.fromEntries(
            globalArgs
                .map((line) => /^ARG\s+(\w+)=(\S+)/i.exec(line))
                .filter(Boolean)
                .map((match) => [match[1], match[2]]),
        );
        expect(defaults.NODE_VERSION).toMatch(/^\d+(\.\d+)*$/);
        expect(defaults.PROXY_IMAGE).toMatch(/^caddy:\d+\.\d+\.\d+$/);
        expect(dockerfile).not.toMatch(/:latest\b/);
    });

    it('installs from the lockfile with npm ci and runs the production build and its two proofs', () => {
        const run = build.lines.filter((line) => /^RUN/i.test(line)).join('\n');
        expect(run).toMatch(/npm ci\b/);
        expect(run).not.toMatch(/npm install\b/);
        expect(run).toMatch(/npm run build/);
        expect(run).toMatch(/node scripts\/check-csp\.mjs/);
        expect(run).toMatch(/node scripts\/check-no-console\.mjs/);
    });

    it('copies the build output and the Caddyfile into the runtime image, and nothing from the source tree', () => {
        expect(web.lines.filter((line) => /^COPY/i.test(line))).toEqual([
            'COPY --from=build /app/dist /srv',
            'COPY deploy/Caddyfile /etc/caddy/Caddyfile',
            'COPY deploy/maintenance.html /etc/caddy/maintenance.html',
        ]);
        expect(web.lines.join('\n')).not.toMatch(/\b(npm|node|apk add|apt)\b/);
    });

    it('accepts only public build arguments (the API base, the operator details the legal pages print), so a secret cannot be baked into a layer', () => {
        const args = lines.filter((line) => /^ARG/i.test(line)).map((line) => /^ARG\s+(\w+)/i.exec(line)[1]);
        expect(new Set(args)).toEqual(new Set(['NODE_VERSION', 'PROXY_IMAGE', 'VITE_API_BASE', 'DEPLOY_ENV', 'VITE_OPERATOR_NAME', 'VITE_OPERATOR_ADDRESS', 'VITE_PRIVACY_EMAIL']));
        expect(lines.filter((line) => /^ENV/i.test(line)).join(' ')).not.toMatch(/SECRET|PASSWORD|TOKEN|KEY/i);
    });

    it('lets the operator details reach the build, so DEPLOY_ENV=production can enforce legal-guard (SEC-20)', () => {
        const run = build.lines.filter((line) => /^(ARG|RUN)/i.test(line)).join('\n');
        for (const name of ['DEPLOY_ENV', 'VITE_OPERATOR_NAME', 'VITE_OPERATOR_ADDRESS', 'VITE_PRIVACY_EMAIL']) {
            expect(run, name).toMatch(new RegExp(`ARG ${name}\\b`));
            expect(run, name).toMatch(new RegExp(`for v in [^;]*\\b${name}\\b`));
        }
        // an empty argument must behave like one that was not passed (the guard treats "" as missing either way, but the defaults must not see a stray empty value)
        expect(run).toMatch(/printenv/);
    });

    it('copies only paths that exist in the repository', () => {
        const sources = build.lines.filter((line) => /^COPY/i.test(line) && !/--from=/i.test(line)).flatMap((line) => line.split(/\s+/).slice(1, -1));
        expect(sources.length).toBeGreaterThan(5);
        for (const source of sources) expect(existsSync(resolve(root, source)), source).toBe(true);
    });

    it('treats an empty argument like an unset one (the app then uses its same-origin defaults)', () => {
        expect(dockerfile).toMatch(/for v in VITE_API_BASE [^;]*; do if \[ -z "\$\(printenv "\$v"\)" \]; then unset "\$v"; fi; done/);
    });
});

describe('.dockerignore', () => {
    const entries = read('.dockerignore')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));

    it('keeps local state, dependencies, git history and every .env file out of the build context', () => {
        for (const entry of ['.git', 'node_modules', 'dist', '.env', '.env.*', 'backend', 'server']) expect(entries, entry).toContain(entry);
        expect(entries).not.toContain('!.env.example');
    });

    it('does not drop anything the build copies', () => {
        for (const needed of ['scripts', 'src', 'public', 'deploy', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'deploy/Caddyfile'])
            expect(entries, needed).not.toContain(needed);
    });
});

describe('what the image serves is what DEP-02 asks for', () => {
    const caddyfile = read('deploy/Caddyfile');

    it('gives hashed assets a year-long immutable cache and index.html a revalidating one, with the shell for client routes', () => {
        expect(caddyfile).toContain('Cache-Control "public, max-age=31536000, immutable"');
        expect(caddyfile).toContain('Cache-Control "public, max-age=0, must-revalidate"');
        expect(caddyfile).toContain('rewrite @client /index.html'); // UI-14: the shell for client routes only; any other address is a real 404 (see client-paths.test.mjs)
    });

    it('drops console and debugger statements in production builds (SEC-25)', () => {
        expect(read('vite.config.ts')).toMatch(/esbuild:\s*mode === 'production' \? \{ drop: \['console', 'debugger'\] \} : \{\}/);
    });
});

describe('check-no-console', () => {
    it('finds console calls and debugger statements in minified code', () => {
        expect(findLeftovers('a();console.log(x);b()').map((item) => item.kind)).toEqual(['console']);
        expect(findLeftovers('function f(){debugger;return 1}').map((item) => item.kind)).toEqual(['debugger']);
        expect(findLeftovers('console . error("x");console.warn(1)')).toHaveLength(2);
    });

    it('leaves clean code alone, including words that merely contain the names', () => {
        expect(findLeftovers('const consoleLike=1;const mydebugger=2;obj.console=3;')).toEqual([]);
    });
});
