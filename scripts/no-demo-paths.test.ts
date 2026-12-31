// GO-08: nothing a visitor can reach may be demo text, a fake data path, or a job that skips moderation.
// Static checks over the committed files (they run in `npm test`, so a regression fails CI, not a customer).
import { PathOrFileDescriptor } from 'fs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path);
        return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
    });

const files = sourceFiles(resolve(root, 'src'));

describe('no demo or placeholder paths reachable by users (NEW-51, BUG-25, BUG-28)', () => {
    it('scans the real source tree', () => {
        expect(files.length).toBeGreaterThan(30);
    });

    it.each([
        ['demo wording', /\bdemo\b|chưa tích hợp|lorem ipsum|coming soon|sắp ra mắt/i],
        ['fake or mock data in shipped code', /\bfake\b|\bmock(ed|s)?\b/i],
        ['an id invented on the client ("JP" + Date.now())', /['"`]JP['"`]\s*\+|Date\.now\(\)\s*\}?`?\s*[,)]\s*\/\/\s*id/],
        ['a made-up CV file name', /CV_\$\{|`CV_|'CV_'/],
    ])('has no %s', (_label, pattern) => {
        const hits = files.filter((file: PathOrFileDescriptor) => pattern.test(readFileSync(file, 'utf8'))).map((file: string) => file.replace(root, ''));
        expect(hits).toEqual([]);
    });

    it('has no leftover talent-search code, and the candidate search has an endpoint (BUG-28, FEAT-14)', () => {
        const hits = files.filter((file: PathOrFileDescriptor) => /talent/i.test(readFileSync(file, 'utf8'))).map((file: string) => file.replace(root, ''));
        expect(hits).toEqual([]);
        // FEAT-14 added the candidate search, so the tab must stay backed by its endpoint.
        expect(read('backend/src/JobHot.Api/Endpoints/SeekerSearchEndpoints.cs')).toMatch(/\/employer\/seekers/);
    });

    it('has no timer that stands in for a request', () => {
        const hits = files.filter((file: PathOrFileDescriptor) => /new Promise\([^)]*setTimeout|await\s+new Promise/.test(readFileSync(file, 'utf8'))).map((file: string) => file.replace(root, ''));
        expect(hits).toEqual([]);
    });
});

describe('a job without an explicit status waits for moderation (NEW-44)', () => {
    const schema = read('backend/db/seed/jobhot.sql');
    const jobsTable = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS jobs'), schema.indexOf('CREATE TABLE IF NOT EXISTS applications'));

    it('defaults jobs.status to pending in the schema', () => {
        expect(jobsTable).toMatch(/status ENUM\('pending', 'active', 'closed'\) NOT NULL DEFAULT 'pending'/);
        expect(jobsTable).not.toMatch(/DEFAULT 'active'/);
    });

    it('seeds the jobs with an explicit status, so the new default cannot change the seed', () => {
        const insert = schema.slice(schema.indexOf('INSERT INTO\n    jobs ('), schema.indexOf('VALUES', schema.indexOf('INSERT INTO\n    jobs (')));
        expect(insert).toContain('status,');
    });

    it('ships a forward-only patch for databases that already exist, and it changes nothing but the default', () => {
        const patch = read('backend/db/004_job_status_default_pending.sql');
        const statements = patch
            .split('\n')
            .filter((line) => line.trim() && !line.trim().startsWith('--'))
            .join(' ');
        expect(statements).toBe("ALTER TABLE `jobs` MODIFY COLUMN `status` ENUM('pending', 'active', 'closed', 'rejected') NOT NULL DEFAULT 'pending';");
    });

    it('is asserted by the seed gate script', () => {
        expect(read('scripts/check-seed.sh')).toMatch(/column_name = 'status'[\s\S]*== "pending"/);
    });
});
