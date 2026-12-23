import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionSchema, seededAccounts, splitStatements, testUserQuery } from './production-schema';

const seed = readFileSync(resolve(process.cwd(), 'backend/db/seed/jobhot.sql'), 'utf8');
const tablesIn = (sql: string) => [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((match) => match[1]);

describe('splitStatements', () => {
    it('splits on semicolons that are real statement ends only', () => {
        const sql = "SET NAMES utf8mb4;\n-- a comment; with a semicolon\nINSERT INTO t (a) VALUES ('x; y'), ('it''s'), ('back\\'slash; still');\n/* block; comment */ SELECT `we;ird` FROM t;";
        expect(splitStatements(sql)).toEqual(['SET NAMES utf8mb4', "INSERT INTO t (a) VALUES ('x; y'), ('it''s'), ('back\\'slash; still')", 'SELECT `we;ird` FROM t']);
    });

    it('keeps a statement with no final semicolon', () => {
        expect(splitStatements('SELECT 1; SELECT 2')).toEqual(['SELECT 1', 'SELECT 2']);
    });
});

describe('productionSchema (GO-06)', () => {
    const output = productionSchema(seed);

    it('keeps every table, so the application still starts', () => {
        expect(tablesIn(output)).toEqual(tablesIn(seed));
        expect(tablesIn(output).length).toBeGreaterThanOrEqual(8);
    });

    it('contains no demo data: no users, jobs, applications, ratings or talent rows', () => {
        const inserts = splitStatements(output).filter((statement) => /^INSERT/i.test(statement));
        expect(inserts).toHaveLength(1);
        expect(inserts[0]).toMatch(/^INSERT INTO\s+categories/i);
        for (const table of ['users', 'jobs', 'applications', 'saved_jobs', 'site_ratings', 'talent_pool']) {
            expect(output, table).not.toMatch(new RegExp(`INSERT\\s+(IGNORE\\s+)?INTO\\s+\`?${table}\\b`, 'i'));
        }
    });

    it('contains none of the seeded e-mail addresses or the shared password hash', () => {
        const { emails, hashes } = seededAccounts(seed);
        for (const email of emails) expect(output.toLowerCase()).not.toContain(email);
        for (const hash of hashes) expect(output).not.toContain(hash);
    });

    it('keeps the reference categories (16 rows) and is valid to pipe into mariadb (statements end with a semicolon)', () => {
        const categories = splitStatements(output).find((statement) => /^INSERT INTO\s+categories/i.test(statement));
        expect(categories!.match(/\(\d+,\s*'/g)).toHaveLength(16);
        expect(output.trimEnd().endsWith(';')).toBe(true);
    });
});

describe('seeded accounts and the go-live check (GO-06, SEC-21, SEC-23)', () => {
    it('finds all 14 seeded users, the admin among them, and the one hash they share', () => {
        const { emails, hashes } = seededAccounts(seed);
        expect(emails).toHaveLength(14);
        expect(emails).toContain('admin@jobhot.vn');
        expect(hashes).toHaveLength(1);
    });

    it('builds one read-only SELECT that matches by e-mail or by hash', () => {
        const query = testUserQuery(seed);
        const { emails, hashes } = seededAccounts(seed);
        expect(query).toMatch(/^SELECT id, email, role FROM users WHERE LOWER\(email\) IN \(/);
        for (const email of emails) expect(query).toContain(`'${email}'`);
        expect(query).toContain(`password IN ('${hashes[0]}')`);
        expect(query).toContain(' OR ');
        expect(query).not.toMatch(/;|\b(delete|drop|update|insert|truncate)\b/i);
    });

    it('refuses to build a check that could pass for the wrong reason', () => {
        expect(() => testUserQuery('CREATE TABLE users (id INT);')).toThrow(/no seeded users/);
    });

    it('is a read-only script that also demands an administrator', () => {
        const script = readFileSync(resolve(process.cwd(), 'scripts/check-no-test-users.sh'), 'utf8');
        expect(script).not.toMatch(/-e "\s*(delete|drop|truncate|update|insert)/i);
        expect(script).toMatch(/role = 'admin'/);
        expect(script).toContain('test-user-query');
    });
});
