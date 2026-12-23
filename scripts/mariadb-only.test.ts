// NEW-04: MariaDB is the database, officially (docs/decisions/0006-mariadb-only.md), and no code carries one machine's connection details.
import { PathOrFileDescriptor } from 'fs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: PathOrFileDescriptor) => readFileSync(f, 'utf8');
const walk = (dir: string, skip: string[], out: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (skip.some((s: string) => p.includes(s))) continue;
        if (statSync(p).isDirectory()) walk(p, skip, out);
        else out.push(p);
    }
    return out;
};

describe('no machine-specific database settings in code', () => {
    const codeFiles = walk('.', ['node_modules', '.git/', 'dist/', '.claude', '.agents', 'backend/src/JobHot.Api/bin', '/obj/', '/bin/']).filter(
        (f) => /\.(cs|ts|tsx|mjs|sh|py|sql|yml|yaml|json|env\.example)$/.test(f) && !f.endsWith('mariadb-only.test.ts'),
    );

    it('no hard-coded Unix socket path (XAMPP, MAMP, Homebrew)', () => {
        for (const f of codeFiles) expect(read(f), f).not.toMatch(/\/opt\/lampp|\/Applications\/(?:XAMPP|MAMP)|mysql\.sock/);
    });

    it('the API takes its connection string from configuration, never from a literal in code', () => {
        for (const f of codeFiles.filter((name) => name.startsWith('backend/src/') && name.endsWith('.cs'))) {
            expect(read(f), f).not.toMatch(/Password=[^;"{$]+;/i);
        }
    });
});

describe('MariaDB is pinned and used everywhere', () => {
    it('the API default server version, .env.example and the configuration doc say mariadb', () => {
        expect(read('backend/src/JobHot.Infrastructure/DependencyInjection.cs')).toMatch(/DefaultServerVersion = "\d+\.\d+\.\d+-mariadb"/);
        expect(read('.env.example')).toMatch(/Database__ServerVersion=\d+\.\d+\.\d+-mariadb/);
        expect(read('docs/configuration.md')).toMatch(/`\d+\.\d+\.\d+-mariadb`/);
    });

    it('CI and the smoke scripts run a mariadb image, never mysql', () => {
        const files = ['.github/workflows/ci.yml', 'scripts/smoke-api-image.sh'];
        for (const f of files) {
            expect(read(f), f).toMatch(/mariadb(?::\d|\b)/);
            expect(read(f), f).not.toMatch(/image:\s*mysql|docker run[^\n]*\bmysql:\d/);
        }
        expect(read('.github/workflows/ci.yml')).toMatch(/image:\s*mariadb:10\.11/);
    });

    it('no Pomelo or connection code is pointed at a plain MySQL server version', () => {
        expect(read('backend/src/JobHot.Infrastructure/DependencyInjection.cs')).not.toMatch(/ServerVersion\.Parse\("\d+\.\d+\.\d+-mysql"\)/i);
    });
});

describe('schema files', () => {
    const files = [
        'backend/db/seed/jobhot.sql',
        ...readdirSync('backend/db')
            .filter((f) => f.endsWith('.sql'))
            .map((f) => `backend/db/${f}`),
    ];

    it('every CREATE TABLE is InnoDB with utf8mb4', () => {
        for (const f of files) {
            for (const m of read(f).matchAll(/CREATE TABLE[\s\S]*?\)\s*(ENGINE[^;]*);/gi)) {
                expect(m[1], f).toMatch(/ENGINE\s*=\s*InnoDB/i);
                expect(m[1], f).toMatch(/CHARSET\s*=\s*utf8mb4/i);
            }
        }
    });

    it('one collation everywhere: nothing says general_ci, and every explicit COLLATE is utf8mb4_unicode_ci', () => {
        for (const f of files) {
            const sql = read(f).replace(/--[^\n]*/g, '');
            expect(sql, f).not.toMatch(/utf8mb4_general_ci/);
            for (const m of sql.matchAll(/COLLATE\s*=?\s*(\w+)/gi)) expect(m[1], f).toBe('utf8mb4_unicode_ci');
        }
    });

    it('every CREATE TABLE names the collation, and patch 004 sets the connection collation (NEW-144)', () => {
        // A table that only says CHARSET gets the charset's default (general_ci), not the database default; patch 004 then failed with
        // "Illegal mix of collations" on a real MariaDB. Likewise its @sal_* variables take the connection collation.
        for (const f of files) {
            for (const m of read(f)
                .replace(/--[^\n]*/g, '')
                .matchAll(/CREATE (?:TEMPORARY )?TABLE[\s\S]*?\)\s*((?:ENGINE|DEFAULT)[^;]*);/gi)) {
                expect(m[1], f).toMatch(/COLLATE\s*=\s*utf8mb4_unicode_ci/i);
            }
        }
        expect(read('backend/db/004_schema_redesign.sql')).toMatch(/SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;/);
    });

    it('the seed no longer patches its own table with ALTER TABLE (BUG-43); the upgrade path is backend/db/005', () => {
        expect(read('backend/db/seed/jobhot.sql')).not.toMatch(/ALTER\s+TABLE/i);
        const users = read('backend/db/seed/jobhot.sql').match(/CREATE TABLE IF NOT EXISTS users \(([\s\S]*?)\) ENGINE/)![1];
        const patch = read('backend/db/005_users_columns_and_collation.sql');
        for (const column of ['cv_data', 'cv_name', 'website', 'company_size']) {
            expect(users, column).toMatch(new RegExp(`\\b${column}\\b`));
            expect(patch, column).toMatch(new RegExp(`ADD COLUMN IF NOT EXISTS \`${column}\``));
        }
        for (const table of ['contact_messages', 'password_resets', 'admin_audit_log'])
            expect(patch, table).toMatch(new RegExp(`\`${table}\` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`));
    });

    it('the database is created as utf8mb4', () => {
        expect(read('backend/db/seed/jobhot.sql')).toMatch(/CREATE DATABASE IF NOT EXISTS jobhot CHARACTER SET utf8mb4/);
    });

    it('the decision is written down and says MySQL is unsupported', () => {
        const adr = read('docs/decisions/0006-mariadb-only.md');
        expect(adr).toMatch(/only supported database/);
        expect(adr).toMatch(/MySQL is not supported/);
    });
});
