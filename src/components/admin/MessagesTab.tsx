import { useState } from 'react';
import { Mail, MessageSquare } from 'lucide-react';
import { PageHead } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import { DenseInput } from '../ui/Field';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import { useDebounced } from '../../hooks/useDebounced';
import type { Paged } from '../../lib/api';
import { cleanQuery, formatDateTime } from '../../lib/format';
import type { ContactMessage } from '../../types/rest';
import { ADMIN_PAGE_SIZE } from './constants';

/** Read-only inbox of what visitors sent through the contact form. The sender's IP address is never sent to the browser. */
const MessagesTab = () => {
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const term = useDebounced(cleanQuery(search));

    const list = useRest<Paged<ContactMessage>>('/admin/messages', { search: term || undefined, page, pageSize: ADMIN_PAGE_SIZE });
    const messages = list.data?.items ?? [];

    return (
        <>
            <PageHead title="Liên hệ từ khách truy cập" sub={list.data ? `${list.data.total} tin nhắn${term ? ' phù hợp' : ''}` : undefined} />
            <div className="mb-4">
                <DenseInput
                    aria-label="Tìm trong tin nhắn"
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder="Tìm theo tên, email, nội dung"
                    className="max-w-xs"
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                </div>
            ) : messages.length === 0 ? (
                <EmptyState icon={MessageSquare} title="Chưa có tin nhắn" className="rounded-card border border-line bg-surface">
                    {term ? 'Thử đổi từ khóa tìm kiếm.' : 'Tin nhắn từ biểu mẫu liên hệ sẽ xuất hiện ở đây.'}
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
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}
        </>
    );
};

export default MessagesTab;
