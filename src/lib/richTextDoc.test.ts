import { describe, expect, it } from 'vitest';
import { parseInline } from './richText';
import { fromDoc, toDoc, type DocNode } from './richTextDoc';

const run = (text: string, ...marks: string[]): DocNode => ({ type: 'text', text, ...(marks.length && { marks: marks.map((type) => ({ type })) }) });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
/** Saved, then shown: each visible character with its style. */
const style = (char: string, bold?: boolean, italic?: boolean) => (char === ' ' ? ' ' : `${char}${bold ? 'B' : ''}${italic ? 'I' : ''}`);
const shown = (text: string) => parseInline(text).flatMap((p) => [...p.text].map((c) => style(c, p.bold, p.italic)));
const wanted = (...nodes: DocNode[]) =>
    nodes.flatMap((n) =>
        [...(n.text ?? '')].map((c) =>
            style(
                c,
                n.marks?.some((m) => m.type === 'bold'),
                n.marks?.some((m) => m.type === 'italic'),
            ),
        ),
    );

describe('richTextDoc', () => {
    it.each(['Mở đầu\ndòng hai\n\n- **một**\n- _hai_\n\n3. ba\n4. bốn', 'Văn bản thường, snake_case và 2 ** 3'])('reads and writes %j unchanged', (text) => {
        expect(fromDoc(toDoc(text, false), false)).toBe(text);
    });

    it('keeps one item per line in the line fields', () => {
        expect(fromDoc(toDoc('- React\n**SQL**', true), true)).toBe('React\n**SQL**');
        expect(fromDoc(toDoc('', true), true)).toBe('');
    });

    it.each([
        [[run('đậm ', 'bold'), run('thường')]],
        [[run('ngh'), run('iê', 'italic'), run('ng')]],
        [[run('a', 'italic'), run('b', 'bold', 'italic'), run('c', 'bold')]],
        [[run('gõ **sao** và _gạch_ thật')]],
        [[run('a*b_c', 'bold'), run(' \\ d', 'italic')]],
    ])('shows on the page what the editor showed: %j', (nodes) => {
        const saved = fromDoc(doc(...nodes), false);
        expect(shown(saved)).toEqual(wanted(...nodes));
    });

    it('does not turn a typed dash or number into a list', () => {
        for (const text of ['- không phải danh sách', '1. cũng không']) {
            const saved = fromDoc(doc(run(text)), false);
            expect(toDoc(saved, false)).toEqual(doc(run(text)));
        }
    });

    it('saves nothing for an empty editor', () => {
        expect(fromDoc(toDoc('', false), false)).toBe('');
    });
});
