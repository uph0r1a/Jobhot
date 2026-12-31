import { useEffect } from 'react';

// FEAT-32 (ADR 0007, phase 1): description, canonical, Open Graph / Twitter and noindex. Titles stay in useDocumentTitle.
// Runs in the browser only, so link-preview bots (Facebook, Zalo) do not see it: that is FEAT-34/35.

export interface DocumentMeta {
    title?: string;
    description?: string;
    /** Path of the page's one address, e.g. "/jobs". */
    path?: string;
    noindex?: boolean;
}

export const siteOrigin = (): string => (import.meta.env.VITE_SITE_URL as string | undefined)?.trim().replace(/\/+$/, '') || window.location.origin;

/** Sets one head tag and returns how to undo it. */
const set = (selector: string, create: [string, Record<string, string>], attr: string, value: string): (() => void) => {
    const found = document.head.querySelector(selector);
    const element = found ?? document.createElement(create[0]);
    const before = element.getAttribute(attr);
    if (!found) {
        Object.entries(create[1]).forEach(([key, val]) => element.setAttribute(key, val));
        document.head.appendChild(element);
    }
    element.setAttribute(attr, value);
    return () => {
        if (!found) element.remove();
        else if (before !== null) element.setAttribute(attr, before);
    };
};

const meta = (key: 'name' | 'property', name: string, value: string) => set(`meta[${key}="${name}"]`, ['meta', { [key]: name }], 'content', value);

const useDocumentMeta = ({ title, description, path, noindex }: DocumentMeta): void => {
    useEffect(() => {
        const undo: Array<() => void> = [];
        // Its own tag, so it never fights the one SystemPage adds (404, 403).
        if (noindex) undo.push(set('meta[data-meta="robots"]', ['meta', { name: 'robots', 'data-meta': 'robots' }], 'content', 'noindex'));
        if (path) {
            const url = `${siteOrigin()}${path}`;
            undo.push(set('link[rel="canonical"]', ['link', { rel: 'canonical' }], 'href', url), meta('property', 'og:url', url));
        }
        if (title) {
            undo.push(meta('property', 'og:title', title), meta('name', 'twitter:title', title));
            undo.push(meta('property', 'og:type', 'website'), meta('property', 'og:site_name', 'JobHot'), meta('name', 'twitter:card', 'summary_large_image'));
            const image = `${siteOrigin()}/og-image.png`;
            undo.push(meta('property', 'og:image', image), meta('name', 'twitter:image', image));
        }
        if (description) {
            undo.push(meta('name', 'description', description), meta('property', 'og:description', description), meta('name', 'twitter:description', description));
        }
        return () => undo.reverse().forEach((restore) => restore());
    }, [title, description, path, noindex]);
};

export default useDocumentMeta;
