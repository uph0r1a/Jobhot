import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// UI-04: category icons are keys. The list of keys lives in three places that must agree: what the screen can draw (src/lib/categoryIcons.tsx), what the API accepts and
// converts (CategoryIcons.cs) and what patch 008 turns the old emoji into. And no emoji is used as an icon in the app (the chat's emoji picker is the one exception: it
// inserts characters into a message the user is writing).
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const tsKeys = [...read('src/lib/categoryIcons.tsx').matchAll(/key: '([a-z0-9-]+)'/g)].map((m) => m[1]);
const cs = read('backend/src/JobHot.Application/Admin/CategoryIcons.cs');
const csKeys = [...cs.match(/Keys = new HashSet<string>[\s\S]*?\};/)![0].matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
const csLegacy = [...cs.matchAll(/\["([^"]+)"\] = "([a-z0-9-]+)"/g)].map((m) => [m[1], m[2]]);
const sql = read('backend/db/008_category_icon_keys.sql');
const sqlMap = [...sql.matchAll(/WHEN '([0-9A-F]+)' THEN '([a-z0-9-]+)'/g)].map((m) => [m[1], m[2]]);
const hexOf = (emoji: string | undefined) => Buffer.from(emoji!.replaceAll('\uFE0F', ''), 'utf8').toString('hex').toUpperCase();

describe('category icon keys', () => {
    it('are the same list in the front end, the API and patch 008', () => {
        expect(tsKeys.length).toBeGreaterThan(20);
        expect([...csKeys].sort()).toEqual([...tsKeys].sort());
        expect([...new Set(sqlMap.map(([, key]) => key))].sort()).toEqual([...tsKeys].sort());
    });

    it('map each legacy emoji to the same key in C# and in SQL, compared by bytes', () => {
        expect(csLegacy).toHaveLength(sqlMap.length);
        for (const [emoji, key] of csLegacy) expect(sqlMap, `${emoji} -> ${key}`).toContainEqual([hexOf(emoji), key]);
    });

    it('patch 008 strips the variation selector on bytes, so no text literal of another collation meets the column (MariaDB error 1270)', () => {
        expect(sql).toMatch(/REPLACE\(CAST\(icon AS BINARY\), X'EFB88F', ''\)/);
        expect(sql).not.toMatch(/CONVERT\(X'EFB88F'/);
    });

    it('patch 008 widens the column, defaults to the folder key and only touches rows that are not keys yet', () => {
        expect(sql).toMatch(/MODIFY COLUMN icon VARCHAR\(32\) DEFAULT 'folder'/);
        expect(sql).toMatch(/ELSE 'folder'/);
        expect(sql).toMatch(/WHERE icon IS NULL OR icon NOT REGEXP '\^\[a-z\]\[a-z0-9-\]\*\$'/);
        expect(sql).not.toMatch(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u); // the patch itself carries no emoji, so the client charset cannot matter
    });
});

describe('no emoji as an icon in the front end', () => {
    const emoji = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2764\u2B50]/u;
    const files = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
            if (entry.isDirectory()) return entry.name === 'gallery' ? [] : files(join(dir, entry.name));
            return /\.(ts|tsx|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [];
        });
    const ALLOWED = ['src/components/messages/Inbox.tsx'];

    it('only the message composer (the user types the emoji into a message) has any', () => {
        const offenders = files(join(root, 'src'))
            .map((file: string) => file.slice(root.length + 1))
            .filter((file: string) => emoji.test(readFileSync(join(root, file), 'utf8')));
        expect(offenders).toEqual(ALLOWED);
    });
});
