// DES-06: what keeps the three public screens tied to the frames, without a browser. The real check is scripts/frames-check.py.
import { PathOrFileDescriptor } from 'fs';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

describe('the Home hero (DES-06)', () => {
    const landing = read('src/pages/Landing.tsx');
    it('does not use the hero picture that was never in public/', () => {
        expect(landing).not.toContain('job-search.webp');
        expect(existsSync('public/job-search.webp')).toBe(false);
    });
    it('holds the latest jobs in the ember panel of the frame, with a real heading', () => {
        expect(landing).toMatch(/aria-labelledby="latest-jobs"[^>]*bg-ember/);
        expect(landing).toContain('text-on-ember');
    });
    it('says only what the data says: no stat or claim is typed into the page', () => {
        expect(landing).not.toMatch(/\d[\d.,]*\+?\s*(việc làm|công ty|ứng viên)/i);
        expect(landing).not.toContain('hôm nay');
    });
});

describe('the card title (DES-06)', () => {
    it('is the sans face, not the serif every h1/h2 gets from the base style', () => {
        expect(read('src/components/jobs/JobCard.tsx')).toContain('font-sans text-base leading-snug');
    });
});

describe('the detail apply panel (NEW-60)', () => {
    const detail = read('src/pages/JobDetail.tsx');
    it('reads the role and gives employers and admins no Apply or Save, not even in the sticky bar', () => {
        expect(detail).toContain("session.role !== 'user'");
        expect(detail).toMatch(/\{!otherRole && \(\s*<div className="glass fixed/);
    });
    it("does not ask the API for a seeker's state when the account is not a seeker", () => {
        expect(detail).toMatch(/!session\.isLoggedIn \|\| otherRole/);
    });
});

describe('wiring (DES-06)', () => {
    it('script, make target, check.sh, CI and AGENTS.md all know it, and the four widths are the four of the task', () => {
        const script = read('scripts/frames-check.py');
        expect(script).toContain('WIDTHS = {"360"');
        for (const w of ['"768"', '"1024"', '"1440"']) expect(script).toContain(w);
        expect(read('Makefile')).toContain('frames-check.py');
        expect(read('scripts/check.sh')).toContain('frames-check.py');
        expect(read('.github/workflows/ci.yml')).toContain('frames-check.py');
        expect(read('AGENTS.md')).toContain('scripts/frames-check.py');
    });
    it('checks all three screens and the employer and admin detail page', () => {
        const script = read('scripts/frames-check.py');
        for (const s of ['"home"', '"jobs"', '"detail"', '"employer"', '"admin"']) expect(script).toContain(s);
    });
});
