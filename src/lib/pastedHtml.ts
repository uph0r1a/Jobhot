/**
 * Prepares pasted HTML for the job editor before the browser parses it. The app's CSP (style-src 'self') ignores style attributes, and Google Docs
 * says bold and italic only that way: they become <strong> and <em>, and every style attribute is then dropped. The editor's schema does the rest.
 */
export const preparePastedHtml = (html: string): string =>
    html
        // Google Docs wraps the whole paste in <b style="font-weight:normal">, which is not bold.
        .replace(/<b\b[^>]*font-weight:\s*normal[^>]*>/gi, '<span>')
        .replace(/<span\b[^>]*?\sstyle="([^"]*)"[^>]*>([\s\S]*?)<\/span>/gi, (_, style: string, inner: string) => {
            const bold = /font-weight:\s*(bold|[6-9]00)/i.test(style);
            const italic = /font-style:\s*italic/i.test(style);
            return `${bold ? '<strong>' : ''}${italic ? '<em>' : ''}${inner}${italic ? '</em>' : ''}${bold ? '</strong>' : ''}`;
        })
        .replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/gi, '');
