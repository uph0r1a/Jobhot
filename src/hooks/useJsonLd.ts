import { useEffect } from 'react';

/**
 * Puts one `<script type="application/ld+json">` in the head while `data` is set, and removes it when the page changes. The JSON is written as text, never as
 * markup, and "<" is escaped so a job description cannot close the tag. A `ld+json` block is data, so the strict script CSP does not apply to it.
 */
const useJsonLd = (data: Record<string, unknown> | null): void => {
    const json = data ? JSON.stringify(data).replace(/</g, '\\u003c') : null;

    useEffect(() => {
        if (!json) return undefined;
        const script = document.createElement('script');
        script.type = 'application/ld+json';
        script.dataset.jobhot = 'jsonld';
        script.textContent = json;
        document.head.appendChild(script);
        return () => script.remove();
    }, [json]);
};

export default useJsonLd;
