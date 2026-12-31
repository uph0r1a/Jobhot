// SEC-20 / GO-07: the consent text, the version the server records, and the retention the policy promises must agree.
import { PathOrFileDescriptor } from 'fs';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: PathOrFileDescriptor) => readFileSync(path, 'utf8');

describe('legal pages and consent (SEC-20)', () => {
    it('LEGAL_VERSION in the front end equals LegalDocuments.Version in the API', () => {
        const front = /LEGAL_VERSION = '([^']+)'/.exec(read('src/lib/legal.ts'))?.[1];
        const back = /Version = "([^"]+)"/.exec(read('backend/src/JobHot.Application/Common/LegalDocuments.cs'))?.[1];
        expect(front).toBeTruthy();
        expect(front).toBe(back);
    });

    it('the consent column exists in a forward-only patch and in the entity', () => {
        const patches = readdirSync('backend/db')
            .filter((name) => name.endsWith('.sql'))
            .map((name) => read(`backend/db/${name}`))
            .join('\n');
        expect(patches).toMatch(/consent_version/);
        expect(patches).toMatch(/consent_at/);
        expect(read('backend/src/JobHot.Infrastructure/Persistence/Entities.cs')).toMatch(/ConsentVersion/);
    });

    it('registration is refused server-side without acceptance', () => {
        expect(read('backend/src/JobHot.Application/Auth/AuthService.cs')).toMatch(/!request\.AcceptTerms/);
        expect(read('backend/src/JobHot.Api/Endpoints/V1Endpoints.cs')).toMatch(/body\.AcceptTerms/);
    });

    it('the sign-up form has an unticked, required consent box linking both pages and sends acceptTerms', () => {
        const register = read('src/pages/Register.tsx');
        expect(register).toMatch(/useState\(false\)/);
        expect(register).not.toMatch(/defaultChecked|checked=\{true\}/);
        expect(register).toMatch(/to="\/terms"/);
        expect(register).toMatch(/to="\/privacy"/);
        expect(register).toMatch(/acceptTerms/);
    });

    it('the pages are routed and linked from the footer', () => {
        const routes = read('src/routes/index.tsx');
        expect(routes).toMatch(/path="\/privacy"/);
        expect(routes).toMatch(/path="\/terms"/);
        const footer = read('src/components/layout/SiteFooter.tsx');
        expect(footer).toMatch(/to: '\/privacy'/);
        expect(footer).toMatch(/to: '\/terms'/);
    });

    it('the privacy text names every kind of personal data the schema holds', () => {
        const text = read('src/pages/Privacy.tsx').toLowerCase();
        for (const word of ['họ tên', 'email', 'mật khẩu', 'số điện thoại', 'ngày sinh', 'giới tính', 'địa chỉ', 'cv', 'địa chỉ ip', 'localstorage', 'ứng tuyển']) {
            expect(text, word).toContain(word);
        }
    });

    it('the retention rules the policy promises (12 months of IPs, 30 days of resets) are what the SQL does', () => {
        expect(existsSync('scripts/retention.sh')).toBe(true);
        const sql = read('backend/db/maintenance/retention.sql');
        expect(sql).toMatch(/contact_messages[^;]*ip[^;]*INTERVAL 12 MONTH/is);
        expect(sql).toMatch(/site_ratings[^;]*ip[^;]*INTERVAL 12 MONTH/is);
        expect(sql).toMatch(/password_resets[^;]*INTERVAL 30 DAY/is);
        const policy = read('src/pages/Privacy.tsx');
        expect(policy).toContain('12 tháng');
        expect(policy).toContain('30 ngày');
    });

    it('legacy one-time codes are deleted once used or a day past expiry (FEAT-31)', () => {
        const sql = read('backend/db/maintenance/retention.sql');
        expect(sql).toContain('DELETE FROM `otp_tokens` WHERE `used` = 1 OR `expires_at` < (UTC_TIMESTAMP() - INTERVAL 1 DAY);');
    });

    it('the retention SQL is not a numbered patch, so reset-db and production setup never run it by accident', () => {
        expect(readdirSync('backend/db').filter((name) => /^retention/.test(name))).toEqual([]);
    });

    it('the pages are marked as a draft for legal review in source, and the guard is part of prebuild', () => {
        expect(read('src/pages/Privacy.tsx')).toMatch(/legal review/);
        expect(read('src/pages/Terms.tsx')).toMatch(/legal review/);
        expect(JSON.parse(read('package.json')).scripts.prebuild).toContain('legal-guard.ts');
    });
});
