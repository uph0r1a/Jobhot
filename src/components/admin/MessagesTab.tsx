import i18n from '../../i18n';
import { fromUrl, pageFromUrl, useUrlFilters } from '../../hooks/useUrlFilters';
import SortSelect from './SortSelect';
import { useState } from 'react';
import { Mail, MessageSquare } from 'lucide-react';
import { FilterPills, PageHead } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import { DenseInput } from '../ui/Field';
import Button from '../ui/Button';
import Chip, { type ChipTone } from '../ui/Chip';
import { useToast } from '../ui/Toast';
import { rest } from '../../lib/api';
import type { ContactMessage } from '../../types/rest';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import { useDebounced } from '../../hooks/useDebounced';
import { cleanQuery, formatDateTime } from '../../lib/format';
import { ADMIN_PAGE_SIZE } from './constants';
import * as schemas from '../../lib/apiSchemas';

type Status = 'unhandled' | 'in_progress' | 'resolved';

// The API declares a plain string; a value this build does not know reads as unhandled.
const statusOf = (message: ContactMessage): Status => (message.status in STATUS ? (message.status as Status) : 'unhandled');

const STATUS: Record<Status, { label: string; tone: ChipTone }> = {
    unhandled: {
        get label() {
            return i18n.t('Chưa xử lý');
        },
        tone: 'warn',
    },
    in_progress: {
        get label() {
            return i18n.t('Đang xử lý');
        },
        tone: 'info',
    },
    resolved: {
        get label() {
            return i18n.t('Đã xử lý');
        },
        tone: 'success',
    },
};

/** The buttons a message offers, by where it stands now. */
const MOVES: Record<Status, { to: Status; label: string }[]> = {
    unhandled: [
        {
            to: 'in_progress',
            get label() {
                return i18n.t('Nhận xử lý');
            },
        },
        {
            to: 'resolved',
            get label() {
                return i18n.t('Đánh dấu đã xử lý');
            },
        },
    ],
    in_progress: [
        {
            to: 'resolved',
            get label() {
                return i18n.t('Đánh dấu đã xử lý');
            },
        },
        {
            to: 'unhandled',
            get label() {
                return i18n.t('Trả về chưa xử lý');
            },
        },
    ],
    resolved: [
        {
            to: 'unhandled',
            get label() {
                return i18n.t('Mở lại');
            },
        },
    ],
};

/** What visitors sent through the contact form, and where each one stands (NEW-179). The sender's IP address is never sent to the browser. */
const MessagesTab = () => {
    const [search, setSearch] = useState(() => fromUrl('q', ''));
    const [page, setPage] = useState(pageFromUrl);
    const [sort, setSort] = useState(() => fromUrl('sort', '-created', ['-created', 'created', 'name', 'email']));
    const sortBy = (value: string) => {
        setSort(value);
        setPage(1);
    };
    const term = useDebounced(cleanQuery(search));
    const [status, setStatus] = useState<Status | 'all'>(() => fromUrl('status', 'all', ['all', ...Object.keys(STATUS)]) as Status | 'all');
    useUrlFilters({ q: [search, ''], status: [status, 'all'], sort: [sort, '-created'], page: [page, 1] });
    const [busy, setBusy] = useState<number | null>(null);
    const toast = useToast();

    const list = useRest('/admin/messages', schemas.paged(schemas.contactMessage), {
        search: term || undefined,
        status: status === 'all' ? undefined : status,
        sort,
        page,
        pageSize: ADMIN_PAGE_SIZE,
    });
    const messages = list.data?.items ?? [];

    const move = async (message: ContactMessage, to: Status) => {
        setBusy(message.id);
        const result = await rest(`/admin/messages/${message.id}/status`, { method: 'PUT', body: { status: to } });
        setBusy(null);

        if (!result.ok) return toast(result.message || i18n.t('Không lưu được trạng thái'), 'error');
        toast(i18n.t('Tin nhắn của {{name}}: {{value}}', { name: message.name, value: STATUS[to].label.toLowerCase() }));
        // The last row of a later page leaves a filtered view: step back instead of showing an empty page.
        if (status !== 'all' && page > 1 && messages.length === 1) setPage(page - 1);
        else list.reload();
    };

    return (
        <>
            <PageHead
                title={i18n.t('Liên hệ từ khách truy cập')}
                sub={list.data ? i18n.t('{{total}} tin nhắn{{value}}', { total: list.data.total, value: term || status !== 'all' ? i18n.t(' phù hợp') : '' }) : undefined}
            />
            <div className="mb-4 flex flex-wrap items-center gap-3">
                <FilterPills
                    label={i18n.t('Lọc theo trạng thái')}
                    value={status}
                    onChange={(value) => {
                        setStatus(value as Status | 'all');
                        setPage(1);
                    }}
                    options={[{ value: 'all', label: i18n.t('Tất cả') }, ...Object.entries(STATUS).map(([value, { label }]) => ({ value, label }))]}
                />
                <DenseInput
                    aria-label={i18n.t('Tìm trong tin nhắn')}
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder={i18n.t('Tìm theo tên, email, nội dung')}
                    className="max-w-xs"
                />
                <SortSelect
                    value={sort}
                    onChange={sortBy}
                    options={[
                        ['-created', 'Mới nhất'],
                        ['created', 'Cũ nhất'],
                        ['name', 'Tên A → Z'],
                        ['email', 'Email A → Z'],
                    ]}
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                </div>
            ) : messages.length === 0 ? (
                <EmptyState icon={MessageSquare} title={i18n.t('Chưa có tin nhắn')} className="rounded-card border border-line bg-surface">
                    {term ? i18n.t('Thử đổi từ khóa tìm kiếm.') : status === 'all' ? i18n.t('Tin nhắn từ biểu mẫu liên hệ sẽ xuất hiện ở đây.') : i18n.t('Không có tin nhắn nào ở trạng thái này.')}
                </EmptyState>
            ) : (
                <ul className={list.loading ? 'flex flex-col gap-3 opacity-60' : 'flex flex-col gap-3'} aria-busy={list.loading}>
                    {messages.map((message) => (
                        <li key={message.id} className="rounded-card border border-line bg-surface p-4">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-[15px] font-bold">{message.name}</p>
                                    <a className="inline-flex min-h-11 items-center gap-1.5 text-[13px] text-muted underline-offset-4 hover:underline" href={`mailto:${message.email}`}>
                                        <Mail className="size-3.5" aria-hidden="true" />
                                        {message.email}
                                    </a>
                                </div>
                                <time className="tnum text-xs text-muted" dateTime={message.createdAt ?? undefined}>
                                    {formatDateTime(message.createdAt)}
                                </time>
                            </div>
                            {/* Plain text: React escapes it, and whitespace-pre-wrap keeps the sender's line breaks. `reading` sets the measure, line-height and wrapping (UI-03). */}
                            <p className="reading mt-3 whitespace-pre-wrap text-[15px]">{message.message}</p>
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                <Chip tone={STATUS[statusOf(message)].tone}>{STATUS[statusOf(message)].label}</Chip>
                                {message.resolvedAt && (
                                    <span className="tnum text-xs text-muted">
                                        {i18n.t('Xử lý lúc')} <time dateTime={message.resolvedAt}>{formatDateTime(message.resolvedAt)}</time>
                                    </span>
                                )}
                                <span className="flex flex-wrap gap-2 sm:ml-auto">
                                    {MOVES[statusOf(message)].map(({ to, label }) => (
                                        <Button
                                            key={to}
                                            variant="secondary"
                                            aria-label={i18n.t('{{label}}: tin nhắn của {{name}}', { label, name: message.name })}
                                            disabled={busy !== null || list.loading}
                                            onClick={() => void move(message, to)}
                                        >
                                            {label}
                                        </Button>
                                    ))}
                                </span>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}
        </>
    );
};

export default MessagesTab;
