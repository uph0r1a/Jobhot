// SEC-04: the PHP web root must not ship OAuth helpers or manifests, and .htaccess must deny dumps/docs.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', 'server');

function walk(dir) {
    return readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : [p];
    });
}

describe('server/ web root (SEC-04)', () => {
    it('has no OAuth token helper or composer manifest', () => {
        expect(existsSync(join(root, 'PHPMailer', 'get_oauth_token.php'))).toBe(false);
        expect(existsSync(join(root, 'PHPMailer', 'composer.json'))).toBe(false);
    });
    it('the SQL dump and migrations live outside the served folder', () => {
        expect(walk(root).filter((p) => /\.(sql|md|json)$/i.test(p))).toEqual([]);
        expect(existsSync(join(root, '..', 'backend', 'db', 'seed', 'jobhot.sql'))).toBe(true);
    });
    it('.htaccess disables listing and denies .sql/.md/.json and PHPMailer/', () => {
        const h = readFileSync(join(root, '.htaccess'), 'utf8');
        expect(h).toMatch(/^Options -Indexes/m);
        expect(h).toMatch(/FilesMatch[^\n]*sql[^\n]*md[^\n]*json/i);
        expect(h).toMatch(/Require all denied/);
        expect(h).toMatch(/RedirectMatch 404[^\n]*PHPMailer/);
        expect(h).toMatch(/HTTP_AUTHORIZATION/); // the pass-through must survive
    });
    it('index.php only requires PHPMailer sources that still exist', () => {
        const refs = [...readFileSync(join(root, 'index.php'), 'utf8').matchAll(/\$phpMailerFolder \. '([^']+)'/g)].map((m) => m[1]);
        for (const r of new Set(refs)) expect(existsSync(join(root, 'PHPMailer', 'src', r))).toBe(true);
        expect(walk(root).some((p) => p.endsWith('get_oauth_token.php'))).toBe(false);
    });
});
