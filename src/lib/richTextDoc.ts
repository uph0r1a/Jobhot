/**
 * The bridge between the stored text (richText.ts) and the WYSIWYG editor's document. The editor shows real bold, italic and lists;
 * what is saved is still the plain marked-up text, so no HTML is stored and existing posts open as they are.
 */
import { BULLET, NUMBER, listItems, parseInline, parseRichText, type Inline } from './richText';

export interface DocNode {
    type?: string;
    text?: string;
    marks?: { type: string }[];
    attrs?: Record<string, unknown>;
    content?: DocNode[];
}

const textNodes = (parts: Inline[]): DocNode[] =>
    parts.map(({ text, bold, italic }) => {
        const marks = [bold && { type: 'bold' }, italic && { type: 'italic' }].filter((mark) => !!mark);
        return { type: 'text', text, ...(marks.length > 0 && { marks }) };
    });

const paragraph = (content: DocNode[]): DocNode => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });

/** `lines`: a one-item-per-line field, where each paragraph is one bullet. */
export const toDoc = (text: string, lines: boolean): DocNode => {
    const content: DocNode[] = lines
        ? listItems(text).map((item) => paragraph(textNodes(item)))
        : parseRichText(text).map((block) => {
              if (block.kind === 'p') return paragraph(block.lines.flatMap((line, at) => [...(at > 0 ? [{ type: 'hardBreak' }] : []), ...textNodes(line)]));
              const items = block.items.map((item) => ({ type: 'listItem', content: [paragraph(textNodes(item))] }));
              return block.kind === 'ul' ? { type: 'bulletList', content: items } : { type: 'orderedList', attrs: { start: block.start }, content: items };
          });
    return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
};

/** Moves the spaces outside the markers: "**word **" would not be read as bold. */
const wrap = (text: string, open: string, close: string): string => {
    const [, before = '', core = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
    return core ? `${before}${open}${core}${close}${after}` : text;
};

const group = <T>(items: T[], same: (a: T, b: T) => boolean): T[][] =>
    items.reduce<T[][]>((groups, item) => {
        const last = groups[groups.length - 1];
        if (last?.[0] !== undefined && same(last[0], item)) last.push(item);
        else groups.push([item]);
        return groups;
    }, []);

const ITALIC_OPEN = '\ue100';
const ITALIC_CLOSE = '\ue101';

const write = (parts: Inline[], escape: boolean): string =>
    group(parts, (a, b) => !!a.bold === !!b.bold)
        .map((bold) => {
            const inner = group(bold, (a, b) => !!a.italic === !!b.italic)
                .map((run) => {
                    const raw = run.map((part) => part.text).join('');
                    const text = escape ? raw.replace(/[\\*_]/g, '\\$&') : raw;
                    return run[0]?.italic ? wrap(text, ITALIC_OPEN, ITALIC_CLOSE) : text;
                })
                .join('');
            return bold[0]?.bold ? wrap(inner, '**', '**') : inner;
        })
        .join('')
        .replace(/([\p{L}\p{N}_])\ue100/gu, '$1\u2060_')
        .replace(/\ue101(?=[\p{L}\p{N}_])/gu, '_\u2060')
        .replace(/[\ue100\ue101]/g, '_');

/** Every visible character with its style. Spaces carry none, since wrap() moves them out of the markers. */
const shape = (parts: Inline[]): string =>
    parts
        .flatMap(({ text, bold, italic }) => [...text].map((char) => (/\s/.test(char) ? ' ' : `${char}${bold ? 'b' : ''}${italic ? 'i' : ''}`)))
        .join('|')
        .trim();

const writeLine = (nodes: DocNode[]): string => {
    const parts = nodes.map((node) => ({
        text: node.text ?? ' ',
        bold: !!node.marks?.some((mark) => mark.type === 'bold'),
        italic: !!node.marks?.some((mark) => mark.type === 'italic'),
    }));
    const plain = write(parts, false).trim();
    // Typed characters that would be read as formatting ("**", "_x_") are kept literal.
    const line = shape(parseInline(plain)).replace(/^[ |]+|[ |]+$/g, '') === shape(parts).replace(/^[ |]+|[ |]+$/g, '') ? plain : write(parts, true).trim();
    // So is a typed "- " or "1. " that is not a list.
    if (BULLET.test(line)) return `\\${line}`;
    return NUMBER.test(line) ? line.replace(/^(\d{1,3})([.)])/, '$1\\$2') : line;
};

const splitAtBreaks = (nodes: DocNode[] = []): DocNode[][] =>
    nodes.reduce<DocNode[][]>(
        (lines, node) => {
            if (node.type === 'hardBreak') lines.push([]);
            else lines[lines.length - 1]?.push(node);
            return lines;
        },
        [[]],
    );

export const fromDoc = (doc: DocNode, lines: boolean): string => {
    const blocks = (doc.content ?? []).map((block) => {
        if (block.type === 'paragraph') return splitAtBreaks(block.content).map(writeLine).filter(Boolean).join('\n');
        const start = Number(block.attrs?.start ?? 1);
        return (block.content ?? [])
            .map((item) => writeLine((item.content ?? []).flatMap((p) => p.content ?? []).map((node) => (node.type === 'hardBreak' ? { type: 'text', text: ' ' } : node))))
            .filter(Boolean)
            .map((line, at) => `${block.type === 'orderedList' ? `${start + at}.` : '-'} ${line}`)
            .join('\n');
    });
    return blocks.filter(Boolean).join(lines ? '\n' : '\n\n');
};
