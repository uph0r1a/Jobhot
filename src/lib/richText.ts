/**
 * The formatting an employer may use in a job post (UI-12): **bold**, _italic_, "- " bullets and "1. " numbered lines.
 * The stored value stays plain text. It is parsed into the blocks below and rendered as React elements (components/ui/RichText.tsx),
 * so whatever else is typed, HTML included, is shown as text and never becomes markup.
 */
export interface Inline {
    text: string;
    bold?: boolean;
    italic?: boolean;
}

export type Block = { kind: 'p'; lines: Inline[][] } | { kind: 'ul'; items: Inline[][] } | { kind: 'ol'; start: number; items: Inline[][] };

// No lookbehind: older iOS Safari rejects the whole script over it. "_" only opens at the start of a word, so snake_case stays as typed.
const MARK = /\*\*(\S(?:.*?\S)??)\*\*|(^|[^\p{L}\p{N}_])_([^\s_](?:.*?[^\s_])??)_(?![\p{L}\p{N}_])/u;
export const BULLET = /^\s*[-•]\s+(.*)$/;
export const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/;

// A backslash keeps the next character literal. The editor adds one only where the text would otherwise be read as formatting (richTextDoc.ts),
// and U+2060 (invisible) lets italic start or end inside a word; both are taken out of what is shown.
const ESCAPED = '\\*_-•.)';
const hide = (text: string): string => text.replace(/\\([\\*_\-•.)])/g, (_, char: string) => String.fromCharCode(0xe000 + ESCAPED.indexOf(char)));
const reveal = (text: string): string => text.replace(/\u2060/g, '').replace(/[\ue000-\ue007]/g, (code) => ESCAPED[code.charCodeAt(0) - 0xe000] ?? '');

export const parseInline = (text: string): Inline[] =>
    parseMarks(hide(text))
        .map((part) => ({ ...part, text: reveal(part.text) }))
        .filter((part) => part.text);

const parseMarks = (text: string, style: Omit<Inline, 'text'> = {}): Inline[] => {
    const match = MARK.exec(text);
    if (!match) return text ? [{ text, ...style }] : [];
    const [whole, bold, before = '', italic] = match;
    const start = match.index + before.length;
    return [
        ...parseMarks(text.slice(0, start), style),
        ...parseMarks(bold ?? italic ?? '', bold === undefined ? { ...style, italic: true } : { ...style, bold: true }),
        ...parseMarks(text.slice(match.index + whole.length), style),
    ];
};

export const parseRichText = (text: string | null | undefined): Block[] => {
    const blocks: Block[] = [];
    let gap = true;

    for (const line of (text ?? '').split(/\r?\n/)) {
        if (!line.trim()) {
            gap = true;
            continue;
        }
        const bullet = BULLET.exec(line);
        const number = NUMBER.exec(line);
        const kind = bullet ? 'ul' : number ? 'ol' : 'p';
        const previous: Block | undefined = gap ? undefined : blocks[blocks.length - 1];
        const block: Block = previous?.kind === kind ? previous : kind === 'p' ? { kind, lines: [] } : kind === 'ul' ? { kind, items: [] } : { kind, start: Number(number?.[1]), items: [] };
        if (block !== previous) blocks.push(block);
        gap = false;
        if (block.kind === 'p') block.lines.push(parseInline(line.trim()));
        else block.items.push(parseInline(bullet?.[1] ?? number?.[2] ?? ''));
    }
    return blocks;
};

/** For the one-item-per-line fields (requirements, benefits…): each line is a bullet, so a typed list marker is dropped. */
export const listItems = (text: string | null | undefined): Inline[][] =>
    (text ?? '')
        .split(/\r?\n/)
        .map((line) => (BULLET.exec(line)?.[1] ?? NUMBER.exec(line)?.[2] ?? line).trim())
        .filter(Boolean)
        .map((line) => parseInline(line));

const escapeHtml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** HTML for the JobPosting structured data only (a string inside JSON, never put into the page). All typed text is escaped. */
export const inlineHtml = (parts: Inline[]): string =>
    parts.map(({ text, bold, italic }) => [bold && '<strong>', italic && '<em>', escapeHtml(text), italic && '</em>', bold && '</strong>'].filter(Boolean).join('')).join('');

export const richTextHtml = (text: string): string =>
    parseRichText(text)
        .map((block) =>
            block.kind === 'p'
                ? block.lines.map((line) => `<p>${inlineHtml(line)}</p>`).join('')
                : `<${block.kind}>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</${block.kind}>`,
        )
        .join('');
