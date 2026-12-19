import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from '../ui/Button';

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
    if (pages <= 1) return null;

    return (
        <nav aria-label="Phân trang" className="mt-5 flex items-center justify-between gap-3">
            <p className="tnum text-sm text-muted" aria-live="polite">
                Trang {page} / {pages}
            </p>
            <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
                    <ChevronLeft className="size-4" aria-hidden="true" />
                    Trước
                </Button>
                <Button variant="outline" size="sm" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)}>
                    Sau
                    <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
            </div>
        </nav>
    );
};

export default Pagination;
