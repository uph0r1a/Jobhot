import { describe, expect, it } from 'vitest';
import { listItems, parseInline, parseRichText, richTextHtml } from './richText';

describe('richText', () => {
    it('reads bold and italic, also nested', () => {
        expect(parseInline('a **b _c_** d')).toEqual([{ text: 'a ' }, { text: 'b ', bold: true }, { text: 'c', bold: true, italic: true }, { text: ' d' }]);
    });

    it('closes a one-letter run at its own marker', () => {
        expect(parseInline('_a_ x_')).toEqual([{ text: 'a', italic: true }, { text: ' x_' }]);
        expect(parseInline('**a** x**')).toEqual([{ text: 'a', bold: true }, { text: ' x**' }]);
    });

    it('leaves ordinary text alone', () => {
        expect(parseInline('__init__')).toEqual([{ text: '__init__' }]);
        expect(parseInline('Lương: 10_000_000')).toEqual([{ text: 'Lương: 10_000_000' }]);
        expect(parseInline('snake_case_name')).toEqual([{ text: 'snake_case_name' }]);
        expect(parseInline('2 ** 3 ** 4')).toEqual([{ text: '2 ** 3 ** 4' }]);
    });

    it('groups paragraphs, bullets and numbered lines', () => {
        const blocks = parseRichText('Mở đầu\ndòng hai\n\n- một\n• hai\n3. ba\n4) bốn');
        expect(blocks.map((block) => block.kind)).toEqual(['p', 'ul', 'ol']);
        expect(blocks[2]).toMatchObject({ start: 3 });
        expect(parseRichText('2026. Một năm')[0]?.kind).toBe('p');
    });

    it('drops typed list markers in the one-per-line fields', () => {
        expect(listItems('- React\n\n2. SQL\nGit').map((item) => item[0]?.text)).toEqual(['React', 'SQL', 'Git']);
    });

    it('escapes everything it puts into the structured data', () => {
        expect(richTextHtml('**<img src=x onerror=alert(1)>**\n- a & b')).toBe('<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong></p><ul><li>a &amp; b</li></ul>');
    });
});
