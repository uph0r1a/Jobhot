// FEAT-33: the head of a prerendered page, and (after a build) the five files themselves.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { absoluteImages, fill, PAGES } from './prerender';

const shell = '<head><meta name="description" content="x" /><title>x</title></head><body><div id="root"></div></body>';

describe('prerender', () => {
    it('puts the markup, title, description and canonical into the shell', () => {
        const html = fill(shell, '<h1>A</h1>', { title: 'Việc làm', description: 'a "b" $& c' }, '/jobs', 'https://jobhot.vn');
        expect(html).toContain('<title>Việc làm · JobHot</title>');
        expect(html).toContain('content="a &quot;b&quot; $&amp; c"');
        expect(html).toContain('<link rel="canonical" href="https://jobhot.vn/jobs" />');
        expect(html).toContain('<div id="root"><noscript><p>Bật JavaScript để xem việc làm và ứng tuyển.</p><h1>A</h1></noscript></div>');
    });
    it('gives the preview image a full address only when the site is known (FEAT-23)', () => {
        const index = readFileSync('index.html', 'utf8');
        expect(absoluteImages(index, 'https://jobhot.vn').match(/content="https:\/\/jobhot\.vn\/og-image\.png"/g)).toHaveLength(2);
        expect(absoluteImages(index, '')).toBe(index);
    });

    it('ships a 1200×630 preview image (FEAT-23)', () => {
        const png = readFileSync('public/og-image.png');
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
        expect(png.length).toBeLessThan(300_000);
    });

    it('fails the build for a page with no heading', () => {
        expect(() => fill(shell, '<p>loading</p>', {}, '/jobs', '')).toThrow(/no <h1>/);
    });
    it.runIf(existsSync('dist/app-shell.html')).each(PAGES)('built page %s has a heading, no spinner page and no job link', (path) => {
        const html = readFileSync(join('dist', path, 'index.html'), 'utf8');
        expect(html).toMatch(/<h1[\s>]/);
        expect(html).not.toContain('Đang tải trang');
        expect(html).not.toMatch(/href="\/viec-lam\//);
    });
});
