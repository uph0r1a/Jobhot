import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode, TdHTMLAttributes } from 'react';
import { cx } from '../../lib/format';

/** `stack`: when the table has less than 48rem of room, each row becomes a card and the header row is kept for screen readers only. */
/** `sticky`: the table scrolls inside its own box and the header row stays at the top of it. */
export const TableWrap = ({ children, stack, sticky }: { children: ReactNode; stack?: boolean; sticky?: boolean }) => (
    <div className={cx('overflow-x-auto rounded-card border border-line bg-surface', stack && '@container', sticky && STICKY)}>
        <table className={cx('w-full border-collapse text-left text-sm', stack && STACK)}>{children}</table>
    </div>
);

// Separate borders, so the header's bottom line travels with the cell when it sticks.
const STICKY = 'max-h-[70vh] overflow-y-auto [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_table]:border-separate [&_table]:border-spacing-0';

const STACK =
    '@3xl:[&_tr:not(:last-child)_td:last-child]:border-b @3xl:[&_tr:last-child_td]:border-b-0 @max-3xl:block @max-3xl:[&_tbody]:block @max-3xl:[&_thead]:sr-only @max-3xl:[&_tr]:block @max-3xl:[&_tr]:border-b @max-3xl:[&_tr]:border-line @max-3xl:[&_tr]:py-2 @max-3xl:[&_td]:block @max-3xl:[&_td]:border-b-0 @max-3xl:[&_td]:py-1.5';

export const Th = ({ children }: { children: ReactNode }) => (
    <th scope="col" className="whitespace-nowrap border-b border-line bg-sunken px-4 py-3 text-xs font-bold text-muted">
        {children}
    </th>
);
interface SortThProps {
    children: string;
    /** The column's sort key; the value is "key" (ascending) or "-key". */
    column: string;
    sort: string;
    onSort: (sort: string) => void;
}

/** A column header that sorts on the server; a second press reverses the order. */
export const SortTh = ({ children, column, sort, onSort }: SortThProps) => {
    const direction = sort === column ? 'ascending' : sort === `-${column}` ? 'descending' : undefined;
    const Arrow = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown;
    return (
        <th scope="col" aria-sort={direction} className="whitespace-nowrap border-b border-line bg-sunken px-4 py-1 text-xs font-bold text-muted">
            <button
                type="button"
                onClick={() => onSort(direction === 'ascending' ? `-${column}` : column)}
                className="inline-flex min-h-11 items-center gap-1 rounded-md focus-ring hover:text-ink lg:min-h-8"
            >
                {children}
                <Arrow className="size-3.5" aria-hidden="true" />
            </button>
        </th>
    );
};

export const Td = ({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cx('border-b border-line px-4 py-3 align-middle last:border-b-0', className)} {...props} />;
