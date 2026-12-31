import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// API-06: reads name the columns they return ("no SELECT *") and no file travels inside JSON. EF Core selects every column of an entity unless the query
// has a Select, so every query that materialises rows must have one in the same statement, or be listed here with the reason it does not need one.
const dir = 'backend/src/JobHot.Infrastructure/Persistence';
const materialises = /\.(FirstOrDefaultAsync|SingleOrDefaultAsync|FirstAsync|SingleAsync|LastOrDefaultAsync|ToListAsync|ToArrayAsync|ToDictionaryAsync|FindAsync|AsAsyncEnumerable)\(/g;

// "file: start of the statement" → how many such statements the file may hold. Shrink this list, do not grow it without a reason.
const ALLOWED: Record<string, { count: number; why: string }> = {
    'EfAdminRepository.cs: var all = await rows.ToListAsync(': { count: 2, why: '`rows` is a Select into a list row' },
    'EfAdminRepository.cs: var items = await rows.Skip(': { count: 2, why: '`rows` is a Select into a list row' },
    'EfMessageRepository.cs: public Task<List<Conversation>> ListAsync(': { count: 1, why: '`Conversations` ends in a Select' },
    'EfMessageRepository.cs: var items = await Conversations(userId)': { count: 1, why: '`Conversations` ends in a Select' },
    'EfAdminRepository.cs: var entity = await db.Jobs.FirstOrDefaultAsync(': { count: 1, why: 'tracked entity that is then changed and saved' },
    'EfAdminRepository.cs: var entity = await db.Categories.FirstOrDefaultAsync(': { count: 1, why: 'tracked entity that is then changed and saved' },
    'EfEmployerRepository.cs: var company = await db.Employers.FirstOrDefaultAsync(': { count: 1, why: 'tracked entity that is then changed and saved' },
    'EfEmployerRepository.cs: var entity = await OwnJobs(employerId).FirstOrDefaultAsync(': { count: 1, why: 'tracked entity that is then changed and saved' },
    'EfFeedbackRepository.cs: return db.SiteRatings.FirstOrDefaultAsync(': { count: 1, why: 'tracked entity that is then changed and saved' },
};

const statements = readdirSync(dir)
    .filter((name) => name.endsWith('.cs'))
    .flatMap((name) => {
        const code = readFileSync(join(dir, name), 'utf8')
            .replace(/\r/g, '')
            .replace(/^\s*\/\/.*$/gm, '');
        return [...code.matchAll(materialises)].map((match) => {
            const start = Math.max(code.lastIndexOf(';', match.index), code.lastIndexOf('{\n', match.index));
            return {
                name,
                text: code
                    .slice(start + 1, match.index + match[0].length)
                    .trim()
                    .replace(/\s+/g, ' '),
            };
        });
    });

describe('projections and uploads (API-06)', () => {
    it('finds the queries it is meant to check', () => {
        expect(statements.length).toBeGreaterThan(30);
    });

    it('selects columns in every query that returns rows', () => {
        const used: Record<string, number> = {};
        const unexplained = statements.filter(({ name, text }) => {
            if (/\.Select(Many)?\(/.test(text)) return false;
            const key = Object.keys(ALLOWED).find((entry) => `${name}: ${text}`.startsWith(entry));
            if (!key) return true;
            used[key] = (used[key] ?? 0) + 1;
            return used[key] > ALLOWED[key]!.count;
        });
        expect(unexplained.map(({ name, text }) => `${name}: ${text}`)).toEqual([]);
        expect(used).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([key, { count }]) => [key, count])));
    });

    it('sends no file as base64 or a data: URL from the browser', () => {
        const api = readFileSync('src/lib/api.ts', 'utf8');
        const account = readFileSync('src/pages/Account.tsx', 'utf8');
        const register = readFileSync('src/pages/Register.tsx', 'utf8');
        expect(api).toContain('body instanceof FormData');
        expect(account).not.toMatch(/readAsDataURL|base64/i);
        // Register reads the chosen picture to draw it on a canvas; what it sends is the canvas Blob.
        expect(register).not.toMatch(/avatar:\s*basic\.avatar\b(?!\.)/);
        expect(register).toContain("form.append('avatar', avatar, 'avatar.jpg')");
    });
});
