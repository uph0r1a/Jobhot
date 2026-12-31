import i18n from '../../i18n';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/** The path to this page. The last item is the page itself and is not a link. */
const Breadcrumb = ({ items }: { items: ReadonlyArray<{ label: string; to?: string }> }) => (
    <nav aria-label={i18n.t('Đường dẫn')}>
        <ol className="flex flex-wrap items-center gap-1 text-sm text-muted">
            {items.map((item, index) => {
                const last = index === items.length - 1;
                return (
                    <li key={item.label} className="flex min-w-0 items-center gap-1">
                        {item.to && !last ? (
                            <Link to={item.to} className="inline-flex min-h-11 items-center rounded-md font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">
                                {item.label}
                            </Link>
                        ) : (
                            <span aria-current={last ? 'page' : undefined} className="truncate text-ink">
                                {item.label}
                            </span>
                        )}
                        {!last && <ChevronRight className="size-4 shrink-0" aria-hidden="true" />}
                    </li>
                );
            })}
        </ol>
    </nav>
);

export default Breadcrumb;
