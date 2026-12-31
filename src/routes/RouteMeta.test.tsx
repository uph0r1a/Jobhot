import robots from '../../public/robots.txt?raw';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import useDocumentMeta from '../hooks/useDocumentMeta';
import { ROUTES } from './manifest';
import { routeMeta } from './RouteMeta';

const head = (selector: string) => document.head.querySelector(selector);

describe('page metadata (FEAT-32)', () => {
    it('marks every page behind a sign-in, and the sign-in pages, noindex', () => {
        for (const [path, rule] of Object.entries(ROUTES)) {
            if (rule.access !== 'public') expect(routeMeta(path).noindex, path).toBe(true);
        }
        expect(routeMeta('/jobs')).toMatchObject({ path: '/jobs' });
        expect(routeMeta('/jobs').noindex).toBeUndefined();
    });

    it('sets the tags and removes them on leaving the page', () => {
        const { unmount } = renderHook(() => useDocumentMeta({ title: 'T', description: 'D', path: '/about', noindex: true }));
        expect(head('link[rel="canonical"]')?.getAttribute('href')).toBe(`${window.location.origin}/about`);
        expect(head('meta[property="og:description"]')?.getAttribute('content')).toBe('D');
        expect(head('meta[property="og:image"]')?.getAttribute('content')).toBe(`${window.location.origin}/og-image.png`);
        expect(head('meta[name="twitter:card"]')?.getAttribute('content')).toBe('summary_large_image');
        expect(head('meta[name="robots"]')).not.toBeNull();
        unmount();
        for (const selector of ['link[rel="canonical"]', 'meta[property="og:title"]', 'meta[name="robots"]']) expect(head(selector)).toBeNull();
    });

    it('keeps private pages out in robots.txt without blocking the API that pages render from', () => {
        for (const [path, rule] of Object.entries(ROUTES)) {
            if (rule.access !== 'public') expect(robots).toContain(`Disallow: ${path}\n`);
        }
        expect(robots).not.toContain('Disallow: /api');
    });
});
