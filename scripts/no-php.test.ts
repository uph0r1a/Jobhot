import { PathOrFileDescriptor } from 'fs';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// MIG-08: the PHP build and the `?action=` adapter are gone for good. This keeps them gone: no PHP file is in the project, the API has no /index.php route, and
// nothing the browser ships or the proxies forward still speaks the old `index.php?action=` style. It walks the folders, so it also works on an unzipped copy.
const SKIP = new Set(['node_modules', '.git', 'dist', 'dist-gallery', 'test-results', 'bin', 'obj', '.cache', 'backups']);
const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = dir === '.' ? entry.name : `${dir}/${entry.name}`;
        if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : walk(path);
        return [path];
    });
const tracked = walk('.');
const read = (file: PathOrFileDescriptor) => readFileSync(file, 'utf8');

describe('the PHP build is decommissioned (MIG-08)', () => {
    it('tracks no PHP source, PHPMailer or .htaccess', () => {
        expect(tracked.filter((file) => /\.(php|phtml)$|(^|\/)\.htaccess$|(^|\/)PHPMailer\//i.test(file))).toEqual([]);
        expect(existsSync('server')).toBe(false);
    });

    it('has no legacy adapter, contract replay tool or PHP parallel stack left', () => {
        for (const gone of ['backend/src/JobHot.Api/Legacy', 'backend/contract', 'deploy/php-legacy', 'deploy/docker-compose.parallel.yml', 'scripts/check-golden.sh'])
            expect(existsSync(gone), gone).toBe(false);
    });

    it('the API does not map or rate-limit the old /index.php route', () => {
        const program = read('backend/src/JobHot.Api/Program.cs');
        expect(program).not.toMatch(/MapLegacy|JobHot\.Api\.Legacy/);
        expect(read('backend/src/JobHot.Api/Infrastructure/RateLimiting.cs')).not.toMatch(/index\.php|"action"/);
        expect(read('backend/src/JobHot.Api/Infrastructure/ExceptionHandling.cs')).not.toMatch(/LegacyPath|LegacyJson/);
    });

    it('no front-end source calls the old action style', () => {
        const sources = tracked.filter((file) => /^src\/.*\.(ts|tsx)$/.test(file) && !/\.test\./.test(file));
        for (const file of sources) expect(read(file), file).not.toMatch(/index\.php|\?action=|\/server\//);
    });

    it('the web server answers an old /server/ address with a plain 404', () => {
        expect(read('deploy/Caddyfile')).toMatch(/handle \/server\/\*\s*\{\s*respond 404/);
    });
});
