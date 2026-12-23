import { PathOrFileDescriptor } from 'fs';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// SEC-10 / GO-02 (security-review "token storage"): the web app never holds the sign-in token. It lives in an HttpOnly cookie, so a script injected into the page
// cannot read it; the page keeps only an in-memory profile. These checks fail if a bearer token or the user's personal data goes back into browser storage.
const root = process.cwd();
const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return sources(join(dir, entry.name));
        return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name) ? [join(dir, entry.name)] : [];
    });

const files = sources(join(root, 'src'));
const read = (file: PathOrFileDescriptor) => readFileSync(file, 'utf8');
const rel = (file: string) => file.replace(root, '');

describe('front-end source (no token in browser storage)', () => {
    it('has files to check', () => expect(files.length).toBeGreaterThan(80));

    it('never sends or builds an Authorization header', () => {
        expect(files.filter((file: any) => /['"`]Authorization['"`]|Bearer\s*\$\{/.test(read(file))).map(rel)).toEqual([]);
    });

    it('never stores a token, role, name, e-mail or avatar in local or session storage', () => {
        const risky = /(local|session)Storage\s*\.\s*(set|get|remove)Item\(\s*['"`](token|accessToken|access_token|role|name|email|avatar|industry|company)['"`]/;
        expect(files.filter((file: any) => risky.test(read(file))).map(rel)).toEqual([]);
    });

    it('the session module keeps only two non-sensitive flags in storage', () => {
        const auth = read(join(root, 'src/lib/auth.ts'));
        expect(auth).toMatch(/REMEMBER_KEY = 'rememberMe'/);
        expect(auth).toMatch(/SIGNED_IN_KEY = 'signedIn'/);
        const keys = new Set([...auth.matchAll(/\b(?:flag|setFlag)\(\s*(\w+)/g)].map((match) => match[1]).filter((name) => name !== 'key'));
        expect([...keys].sort()).toEqual(['REMEMBER_KEY', 'SIGNED_IN_KEY']);
    });

    it('sends every API call with the cookie and the client header', () => {
        const api = read(join(root, 'src/lib/api.ts'));
        expect(api.match(/credentials: 'include'/g)).toHaveLength(2); // rest() and restDownload()
        expect(api.match(/CLIENT_HEADERS/g)?.length).toBeGreaterThanOrEqual(3);
    });
});

describe('API source (cookie attributes)', () => {
    const cookie = readFileSync(join(root, 'backend/src/JobHot.Api/Infrastructure/SessionCookie.cs'), 'utf8');

    it('sets HttpOnly, Secure over https, SameSite=Lax, Path=/ and no Domain', () => {
        expect(cookie).toMatch(/HttpOnly = true/);
        expect(cookie).toMatch(/Secure = request\.IsHttps/);
        expect(cookie).toMatch(/SameSite = SameSiteMode\.Lax/);
        expect(cookie).toMatch(/Path = "\/"/);
        expect(cookie).not.toMatch(/Domain\s*=/);
    });

    it('uses the __Host- prefix over https', () => {
        expect(cookie).toMatch(/SecureName = "__Host-jobhot_session"/);
    });

    it('both entry points use the same authentication and CSRF guard', () => {
        for (const program of ['backend/src/JobHot.Api/Program.cs', 'backend/tests/JobHot.Api.Harness/Program.cs']) {
            const text = readFileSync(join(root, program), 'utf8');
            expect(text, program).toMatch(/AddJobHotAuthentication\(\)/);
            expect(text, program).toMatch(/UseJobHotCsrfGuard\(\)/);
        }
    });

    it('the browser login answer carries no token', () => {
        const endpoints = readFileSync(join(root, 'backend/src/JobHot.Api/Endpoints/V1Endpoints.cs'), 'utf8');
        expect(endpoints).toMatch(/new LoginResponse\(null, "Cookie"/);
    });
});
