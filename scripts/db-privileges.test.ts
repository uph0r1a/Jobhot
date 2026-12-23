// DEP-06: the API's database account has SELECT, INSERT, UPDATE and DELETE on jobhot and nothing else. That is only safe while the API never changes the schema, so these
// checks guard both halves without a database: the backend source contains no statement that needs more than DML, and the migrate step grants exactly that.
// The grant itself is proved on a real MariaDB by scripts/check-migrate.sh.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (name === 'bin' || name === 'obj') return [];
        return statSync(path).isDirectory() ? walk(path) : [path];
    });

describe("the API's database account (DEP-06)", () => {
    // Anything below would run as the application account and fail, or tempt someone to widen the grant. The schema belongs to backend/db/*.sql (and later the EF
    // migrations bundle, MIG-09), applied by the migrate service as root.
    const forbidden = [
        [/\bEnsureCreated(Async)?\b/, 'EnsureCreated builds the schema'],
        [/\.Migrate(Async)?\s*\(/, 'Database.Migrate applies migrations at start-up (the migrate service does that, as root)'],
        [/\bExecuteSql(Raw|Interpolated)?(Async)?\b/, 'raw SQL'],
        [/\bFromSql(Raw|Interpolated)?\b/, 'raw SQL'],
        [/\bSqlQuery(Raw)?\b/, 'raw SQL'],
        [/\b(Db|MySql)Command\b|\bCreateCommand\s*\(|\bCommandText\b/, 'a hand-written command'],
        [/\b(CREATE|ALTER|DROP|TRUNCATE)\s+(TABLE|INDEX|DATABASE|USER|TRIGGER|VIEW|PROCEDURE)\b/i, 'DDL'],
        [/\bLOCK\s+TABLES\b|\bGET_LOCK\b|\bLOAD\s+DATA\b|\bINTO\s+OUTFILE\b|\bGRANT\s+\w+\s+ON\b/i, 'a statement that needs more than SELECT, INSERT, UPDATE, DELETE'],
    ];

    it('has no backend source that needs more than SELECT, INSERT, UPDATE and DELETE', () => {
        const files = walk(resolve(root, 'backend/src')).filter((f: string) => f.endsWith('.cs'));
        expect(files.length).toBeGreaterThan(50);
        const found = [];
        for (const file of files) {
            const text = readFileSync(file, 'utf8');
            for (const [pattern, why] of forbidden) if ((pattern as RegExp).test(text)) found.push(`${file.slice(root.length + 1)}: ${why}`);
        }
        expect(found).toEqual([]);
    });

    const migrate = read('deploy/migrate/migrate.sh');

    it('grants exactly SELECT, INSERT, UPDATE, DELETE on the database, after revoking everything the account had', () => {
        expect(migrate).toContain("'GRANT SELECT, INSERT, UPDATE, DELETE ON $DB.* TO '");
        expect(migrate).toContain("'REVOKE ALL PRIVILEGES, GRANT OPTION FROM '");
        expect(migrate.indexOf('REVOKE ALL PRIVILEGES')).toBeLessThan(migrate.indexOf('GRANT SELECT, INSERT, UPDATE, DELETE'));
        const grants = migrate.match(/'GRANT [^']*'/g) ?? [];
        expect(grants).toHaveLength(1);
        expect(migrate).not.toMatch(/GRANT ALL|WITH GRANT OPTION|\*\.\*/);
    });

    it('refuses root as the API account and fails the deploy when the read-back differs', () => {
        expect(migrate).toMatch(/MARIADB_USER" != "root"/);
        expect(migrate).toContain('DELETE,INSERT,SELECT,UPDATE\\t0\\t0\\t0\\t0');
        expect(migrate).toContain('stopping the deploy');
    });

    it('has no apostrophe inside a ${VAR:?message} guard (bash pairs them up across lines and silently swallows the next guard)', () => {
        const guards = migrate.split('\n').filter((line) => /\$\{\w+:\?/.test(line));
        expect(guards.length).toBeGreaterThanOrEqual(3);
        for (const line of guards) expect(line.replace(/^: "/, '').replace(/"$/, '')).not.toContain("'");
    });

    it('does not let the database image create the account (it would get all rights): only migrate knows MARIADB_USER', () => {
        const compose = read('deploy/docker-compose.yml');
        const db = compose.slice(compose.indexOf('\n  db:'), compose.indexOf('\n  migrate:'));
        const executable = db
            .split('\n')
            .filter((line) => !line.trim().startsWith('#'))
            .join('\n');
        expect(executable).not.toContain('MARIADB_USER');
        expect(executable).not.toContain('MARIADB_PASSWORD');
        const mig = compose.slice(compose.indexOf('\n  migrate:'), compose.indexOf('\n  api:'));
        expect(mig).toContain('MARIADB_USER: ${MARIADB_USER:?');
        expect(mig).toContain('MARIADB_PASSWORD: ${MARIADB_PASSWORD:?');
    });

    it('matches the account the local development script creates', () => {
        expect(read('scripts/dev-up.sh')).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON jobhot.*');
    });
});
