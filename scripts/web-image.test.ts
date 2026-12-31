// DEP-02: static checks of the web image's recipe. They cannot build the image (CI's `web-image` job does, with scripts/smoke-web-image.sh); they stop the
// mistakes a build would only reveal late: a secret baked in as a build argument, a copied path that does not exist, Node left in the runtime image,
// a `.dockerignore` that drops something the build needs or lets .env in.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findLeftovers } from './check-no-console';

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const dockerfile = read('Dockerfile');
const lines = dockerfile
    .replace(/\\\r?\n\s*/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
const stages: any[] = [];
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
                .map((match) => [match![1], match![2]]),
        );
        expect(defaults.NODE_VERSION).toMatch(/^\d+(\.\d+)*$/);
        expect(defaults.PROXY_IMAGE).toMatch(/^caddy:\d+\.\d+\.\d+$/);
        expect(dockerfile).not.toMatch(/:latest\b/);
    });

    it('installs from the lockfile with npm ci and runs the production build and its two proofs', () => {
        const run = build.lines.filter((line: any) => /^RUN/i.test(line)).join('\n');
        expect(run).toMatch(/npm ci\b/);
        expect(run).not.toMatch(/npm install\b/);
        expect(run).toMatch(/npm run build/);
        expect(run).toMatch(/node scripts\/check-csp\.ts/);
        expect(run).toMatch(/node scripts\/check-no-console\.ts/);
    });

    it('copies the build output and the Caddyfile into the runtime image, and nothing from the source tree', () => {
        expect(web.lines.filter((line: any) => /^COPY/i.test(line))).toEqual([
            'COPY --from=build /app/dist /srv',
            'COPY deploy/Caddyfile /etc/caddy/Caddyfile',
            'COPY deploy/maintenance.html /etc/caddy/maintenance.html',
        ]);
        expect(web.lines.join('\n')).not.toMatch(/\b(npm|node|apk add|apt)\b/);
    });

    it('accepts only public build arguments (the API base, the operator details the legal pages print), so a secret cannot be baked into a layer', () => {
        const args = lines.filter((line) => /^ARG/i.test(line)).map((line) => /^ARG\s+(\w+)/i.exec(line)![1]);
        expect(new Set(args)).toEqual(
            new Set([
                'NODE_VERSION',
                'PROXY_IMAGE',
                'VITE_API_BASE',
                'DEPLOY_ENV',
                'VITE_OPERATOR_NAME',
                'VITE_OPERATOR_ADDRESS',
                'VITE_PRIVACY_EMAIL',
                'VITE_BILLING',
                'VITE_SITE_URL',
                'VITE_SOCIAL_PROVIDERS',
            ]),
        );
        expect(lines.filter((line) => /^ENV/i.test(line)).join(' ')).not.toMatch(/SECRET|PASSWORD|TOKEN|KEY/i);
    });

    it('lets the operator details reach the build, so DEPLOY_ENV=production can enforce legal-guard (SEC-20)', () => {
        const run = build.lines.filter((line: any) => /^(ARG|RUN)/i.test(line)).join('\n');
        for (const name of ['DEPLOY_ENV', 'VITE_OPERATOR_NAME', 'VITE_OPERATOR_ADDRESS', 'VITE_PRIVACY_EMAIL']) {
            expect(run, name).toMatch(new RegExp(`ARG ${name}\\b`));
            expect(run, name).toMatch(new RegExp(`for v in [^;]*\\b${name}\\b`));
        }
        // an empty argument must behave like one that was not passed (the guard treats "" as missing either way, but the defaults must not see a stray empty value)
        expect(run).toMatch(/printenv/);
    });

    it('copies only paths that exist in the repository', () => {
        const sources = build.lines.filter((line: any) => /^COPY/i.test(line) && !/--from=/i.test(line)).flatMap((line: any) => line.split(/\s+/).slice(1, -1));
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
        for (const entry of ['.git', 'node_modules', 'dist', '.env', '.env.*', 'backend']) expect(entries, entry).toContain(entry);
        expect(entries).not.toContain('!.env.example');
    });

    it('does not drop anything the build copies', () => {
        for (const needed of ['scripts', 'src', 'public', 'deploy', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'deploy/Caddyfile'])
            expect(entries, needed).not.toContain(needed);
    });
});

// The first failure of the CI job `web-image` (DEP-02): src/index.css imports ../docs/design/tokens.css and src/components/cv/Library.tsx imports ../../../docs/design/cv.css,
// but the build stage copied only index.html, public, src, scripts and the Caddyfile, and .dockerignore drops docs/: `npm run build` inside the image failed with "Can't resolve".
// This reads every relative import of the application code (not the tests) and requires every file it reaches outside src/ and public/ to be copied by the build stage and not ignored.
describe('the build stage has every file the application imports (DEP-02)', () => {
    const walk = (dir: string): string[] =>
        readdirSync(dir).flatMap((name) => {
            const path = resolve(dir, name);
            return statSync(path).isDirectory() ? walk(path) : [path];
        });
    const sourceFiles = walk(resolve(root, 'src')).filter((file: string) => /\.(tsx?|css)$/.test(file) && !/\.test\.|[\\/]test[\\/]/.test(file));
    const importPattern = /(?:\bfrom\s+|\bimport\s+|@import\s+|\bimport\()\s*['"](\.{1,2}\/[^'"?]+)/g;
    const outside = new Set();
    for (const file of sourceFiles) {
        for (const match of readFileSync(file, 'utf8').matchAll(importPattern)) {
            const target = resolve(dirname(file), match[1]);
            const inside = target.startsWith(resolve(root, 'src') + sep) || target.startsWith(resolve(root, 'public') + sep);
            if (!inside) outside.add(relative(root, target).split(sep).join('/'));
        }
    }
    const copied = build.lines.filter((line: any) => /^COPY/i.test(line) && !/--from=/i.test(line)).flatMap((line: any) => line.split(/\s+/).slice(1, -1));
    // .dockerignore: the last matching pattern wins; a pattern matches a path or any folder above it; `*` stays inside one path segment.
    const patterns = read('.dockerignore')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));
    const ignored = (path: unknown) => {
        let result = false;
        for (const raw of patterns) {
            const negate = raw.startsWith('!');
            const body = (negate ? raw.slice(1) : raw).replace(/^\//, '');
            const regex = new RegExp(
                '^' +
                    body
                        .split('*')
                        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
                        .join('[^/]*') +
                    '(/.*)?$',
            );
            if (regex.test(path as string)) result = !negate;
        }
        return result;
    };

    it('finds the two design-system stylesheets, so this test would have caught the failure', () => {
        expect([...outside].sort()).toEqual(['docs/design/cv.css', 'docs/design/tokens.css']);
    });

    it.each([...outside])('%s is copied by the build stage and not dropped by .dockerignore', (path) => {
        expect(existsSync(resolve(root, path as string)), `${path} exists`).toBe(true);
        expect(
            copied.some((source: any) => source === path || (path as any).startsWith(source.replace(/\/$/, '') + '/')),
            `the build stage has no COPY for ${path}`,
        ).toBe(true);
        expect(ignored(path), `.dockerignore drops ${path}`).toBe(false);
    });

    it('still keeps the rest of docs/ and the secrets out of the context', () => {
        expect(ignored('docs/deploy.md')).toBe(true);
        expect(ignored('docs/design/direction.md')).toBe(true);
        expect(ignored('docs/design/frames/ember-desktop-home.html')).toBe(true);
        expect(ignored('.env')).toBe(true);
        expect(ignored('src/main.tsx')).toBe(false);
    });
});

describe('what the image serves is what DEP-02 asks for', () => {
    const caddyfile = read('deploy/Caddyfile');

    it('gives hashed assets a year-long immutable cache and index.html a revalidating one, with the shell for client routes', () => {
        expect(caddyfile).toContain('Cache-Control "public, max-age=31536000, immutable"');
        expect(caddyfile).toContain('Cache-Control "public, max-age=0, must-revalidate"');
        expect(caddyfile).toContain('rewrite @client /app-shell.html'); // UI-14: the shell for client routes only; any other address is a real 404 (see client-paths.test.ts)
    });

    it('drops console and debugger statements in production builds (SEC-25)', () => {
        expect(read('vite.config.ts')).toMatch(/esbuild:\s*mode === 'production' \? \{ drop: \['console', 'debugger'\] \} : \{\}/);
    });
});

describe('the web image size is measured and held (DEP-19)', () => {
    const smoke = read('scripts/smoke-web-image.sh');

    it('prints the size, writes it to the CI run summary, and fails above a ceiling that can be overridden', () => {
        expect(smoke).toContain('>> image size:');
        expect(smoke).toMatch(/GITHUB_STEP_SUMMARY[\s\S]*### Web image/);
        expect(smoke).toMatch(/MAX_MB:-(\d+)/);
        expect(smoke).toMatch(/check "the image is small/);
    });

    it('keeps the ceiling below what a Node stage that slipped into the image would weigh, and above a plausible Caddy image', () => {
        const ceiling = Number(/MAX_MB:-(\d+)/.exec(smoke)![1]);
        expect(ceiling).toBeGreaterThanOrEqual(80); // Caddy base (tens of MB) plus a ~1.5 MB bundle must fit
        expect(ceiling).toBeLessThanOrEqual(150); // node:22-slim alone is ~220 MB
    });

    it('measures the size after the image was started and checked, so a failed check still reports it', () => {
        expect(smoke.indexOf('>> image size:')).toBeGreaterThan(smoke.indexOf('no console output left in the shipped scripts'));
        expect(smoke.indexOf('>> image size:')).toBeLessThan(smoke.indexOf('All checks passed.'));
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
