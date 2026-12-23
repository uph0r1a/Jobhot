import { PathOrFileDescriptor } from 'fs';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// SEC-22 / GO-02 (security-review "SQL injection" and least privilege): the API reaches the database only through EF Core LINQ. No raw SQL, no DDL, no run-time
// migrations: so nothing is string-built into a query, and the database account the API uses needs no more than SELECT, INSERT, UPDATE and DELETE (DEP-06).
const root = process.cwd();
const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : sources(join(dir, entry.name));
        return entry.name.endsWith('.cs') ? [join(dir, entry.name)] : [];
    });

const forbidden =
    /\b(FromSql\w*|ExecuteSql\w*|SqlQuery\w*|EnsureCreated\w*|Database\.Migrate\w*|MigrateAsync)\b|"\s*(CREATE|ALTER|DROP|TRUNCATE|GRANT)\s+(TABLE|INDEX|DATABASE|SCHEMA|USER|VIEW|PROCEDURE|ON)\b/;

describe('backend source', () => {
    const files = sources(join(root, 'backend/src'));

    it('has files to check', () => expect(files.length).toBeGreaterThan(50));

    it('runs no raw SQL, DDL or EF migrations at run time', () => {
        const hits = files.filter((file: PathOrFileDescriptor) => forbidden.test(readFileSync(file, 'utf8'))).map((file: string) => file.replace(root, ''));
        expect(hits).toEqual([]);
    });

    it('the pattern catches what it is meant to catch', () => {
        for (const bad of ['db.Database.ExecuteSqlRaw("x")', 'ctx.Users.FromSqlInterpolated($"..")', 'db.Database.EnsureCreated()', 'await db.Database.MigrateAsync()', 'var s = "ALTER TABLE t";'])
            expect(forbidden.test(bad), bad).toBe(true);
        for (const fine of ['var s = "Create account";', 'db.Users.Where(u => u.Id == id)', 'EF.Functions.Like(a, b, c)']) expect(forbidden.test(fine), fine).toBe(false);
    });
});
