import i18n from '../../i18n';
import { useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button';

interface PaginationProps {
    page: number;
    pageSize: number;
    total: number;
    onPage: (page: number) => void;
    disabled?: boolean;
}

/** "Trước / Sau" paging for the server-paginated lists. Renders nothing when everything fits on one page. */
const Pagination = ({ page, pageSize, total, onPage, disabled }: PaginationProps) => {
    const pages = Math.max(1, Math.ceil(total / pageSize));
    // FEAT-29: a page from the address may be past the end; go to the last one.
    useEffect(() => {
        if (total > 0 && page > pages) onPage(pages);
    }, [page, pages, total, onPage]);
    if (pages <= 1) return null;

    return (
        <nav aria-label={i18n.t('Phân trang')} className="mt-5 flex items-center justify-between gap-3">
            <p className="tnum text-sm text-muted" aria-live="polite">
                Trang {page} / {pages}
            </p>
            <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
                    <ChevronLeft className="size-4" aria-hidden="true" />
                    {i18n.t('Trước')}
                </Button>
                <Button variant="secondary" size="sm" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)}>
                    Sau
                    <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
            </div>
        </nav>
    );
};

export default Pagination;
