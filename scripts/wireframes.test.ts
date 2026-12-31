import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../src/routes/manifest';
import { SCREENS, renderAll } from './wireframes';

// UI-01: the committed wireframes are what the generator draws, every page of the app has one, and every callout points at a finding.
const root = join(import.meta.dirname, '..');
const dir = join(root, 'docs', 'design', 'wireframes');
/** Addresses without a wireframe: plain text pages and the one-button unsubscribe page. Redirects are skipped by rule. */
const NOT_DRAWN = ['/about', '/verify-email', '/privacy', '/terms', '/contact', '/alerts/unsubscribe'];
const lf = (value: string) => value.replaceAll('\r\n', '\n');

describe('wireframes', () => {
    const files = renderAll();

    it('are committed as generated (run `node scripts/wireframes.ts` after a change)', () => {
        expect(readdirSync(dir).sort()).toEqual([...files.keys()].sort());
        for (const [name, content] of files) expect(lf(readFileSync(join(dir, name), 'utf8')), name).toBe(content);
    });

    it('cover every page of the route manifest', () => {
        const drawn = new Set(SCREENS.flatMap((screen) => screen.routes));
        const pages = Object.entries(ROUTES)
            .filter(([, rule]) => !('redirectTo' in rule))
            .map(([path]) => path);
        expect(pages.filter((path) => !drawn.has(path) && !NOT_DRAWN.includes(path))).toEqual([]);
        expect([...drawn].filter((path) => !pages.includes(path))).toEqual([]);
    });

    it('cover every page group of the ticket, each at desktop and phone width', () => {
        const groups = new Set(SCREENS.map((screen) => screen.group));
        expect([...groups]).toEqual(expect.arrayContaining(['Landing', 'Job search / results', 'Job detail', 'Auth', 'Seeker dashboard', 'Employer dashboard', 'Admin console']));
        for (const screen of SCREENS) for (const device of ['desktop', 'phone']) expect(files.has(`${screen.id}-${device}.svg`), screen.id).toBe(true);
    });

    it('only cite findings that docs/design/research.md records', () => {
        const research = readFileSync(join(root, 'docs', 'design', 'research.md'), 'utf8');
        const known = new Set([...research.matchAll(/^\| (R\d+) \|/gm)].map((match) => match[1]));
        const cited = new Set([...files.values()].flatMap((content) => [...content.matchAll(/\[(R\d+)\]/g)].map((match) => match[1])));
        expect([...cited].filter((ref) => !known.has(ref))).toEqual([]);
        expect(cited.size).toBeGreaterThan(0);
    });
});
