/** FEAT-10: a spreadsheet must show user text as text, never run it, so cells that could start a formula get a leading apostrophe. */
const cell = (value: unknown): string => {
    const text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
};

/** With a byte-order mark, so Excel reads Vietnamese correctly. */
export const toCsv = (header: string[], rows: unknown[][]): Blob => new Blob(['\uFEFF', [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
