import { describe, expect, it } from 'vitest';
import { preparePastedHtml } from './pastedHtml';

describe('preparePastedHtml', () => {
    it('keeps the bold and italic of a Google Docs paste and drops every style', () => {
        const html = '<b style="font-weight:normal;" id="docs-1"><p style="margin:0"><span style="font-weight:700">đậm</span> <span style="font-style:italic;color:red">nghiêng</span></p></b>';
        const out = preparePastedHtml(html);
        expect(out).toContain('<strong>đậm</strong> <em>nghiêng</em>');
        expect(out).not.toMatch(/style=|<b\b/);
    });
});
