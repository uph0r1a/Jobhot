import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = ['TODO', 'TEST', 'COMPLETE'].map((name) => readFileSync(`${name}.md`, 'utf8').split('## Legacy section map')[0]);
const rows = (text: string | undefined) => [...text!.matchAll(/^\| (\d+) \| `([^`]+)` \|/gm)].map((m) => ({ number: Number(m[1]), id: m[2] }));
const checklist = (text: string) => [...text.matchAll(/^\| \[.\] \| `([^`]+)` \|/gm)].map((m) => m[1]);
function validate([todo, test, complete]: string[]) {
    const ids = new Set();
    for (const file of [todo, test, complete]) {
        const entries = rows(file);
        for (const { id } of entries) {
            if (ids.has(id)) throw Error(`Duplicate ID: ${id}`);
            ids.add(id);
        }
        const total = file.match(/^\| \*\*Total(?: open)?\*\* \| \*\*(\d+)\*\* \|/m);
        expect(Number(total?.[1])).toBe(entries.length);
        const summary = file.slice(0, total!.index);
        const counts = [...summary.matchAll(/^\| (.+?) \| (\d+) \|$/gm)];
        expect(counts).toHaveLength(7);
        counts.forEach(([, name, count], i) => {
            const group = file === test ? name[0] : String(i + 1);
            const section = file.split(`\n${file === test ? '###' : '##'} ${group}. `)[1]?.split(/\n##/)[0] ?? '';
            const list: any[] = file === test ? checklist(section) : rows(section);
            if (file === test && list.length) {
                const table = section.split('\n\n').find((block: string) => block.startsWith('| Done |')) ?? '';
                expect(checklist(table), name).toEqual(list);
            }
            expect(list.length, name).toBe(Number(count));
            if (file !== test) list.forEach((r, n) => expect(r.number, r.id).toBe(n + 1));
        });
        expect(counts.reduce((n, m) => n + Number(m[2]), 0)).toBe(entries.length);
    }
    const details = rows(test);
    details.forEach((r, n) => expect(r.number, r.id).toBe(n + 1));
    expect(checklist(test).sort()).toEqual(details.map((r) => r.id).sort());
    expect(todo).toContain(
        `Completed and moved to \`COMPLETE.md\`: **${rows(complete).length}** items. Finished in code, waiting for your test or decision (\`TEST.md\`): **${details.length}** items.`,
    );
}
describe('NEW-154 tracker integrity', () => {
    it('checks every numbered row and every acceptance step', () => validate(files));
    it('rejects an ID in two files', () => expect(() => validate([files[0], files[1], files[2].replace(/(\| 1 \| `)[^`]+/, `$1${rows(files[0])[0].id}`)])).toThrow(/Duplicate ID/));
    it('rejects missing details', () => expect(() => validate([files[0], files[1].replace(/^\| 1 \| .+$/m, ''), files[2]])).toThrow());
    it('rejects an incorrect total', () => expect(() => validate([files[0].replace(/Total open\*\* \| \*\*\d+/, 'Total open** | **0'), ...files.slice(1)])).toThrow());
});

describe('check-trackers.py', () => {
    it('accepts a category with no open row', () => {
        const dir = mkdtempSync(join(tmpdir(), 'trackers-'));
        try {
            mkdirSync(join(dir, 'scripts'));
            cpSync('scripts/check-trackers.py', join(dir, 'scripts', 'check-trackers.py'));
            const glance = '| [Migration](#mig) | 0 |\n| [Features](#feat) | 1 |\n| **Total open** | **1** |\nCompleted and moved to `COMPLETE.md`: **0** items. Waiting (`TEST.md`): **0** items.';
            writeFileSync(join(dir, 'TODO.md'), `${glance}\n## 1. Migration\n## 2. Features\n| 1 | \`UI-99\` | x |\n`);
            writeFileSync(join(dir, 'TEST.md'), '| **Total** | **0** |\n## Item details\n');
            writeFileSync(join(dir, 'COMPLETE.md'), '| **Total** | **0** |\n');
            expect(() => execFileSync('python3', [join(dir, 'scripts', 'check-trackers.py')], { stdio: 'pipe' })).not.toThrow();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
