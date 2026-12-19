import { useState } from 'react';
import { ClipboardList, Check, Ban } from 'lucide-react';
import { PageHead, FilterPills, TableWrap, Th, Td, ConfirmDialog } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Button from '../ui/Button';
import { DenseInput } from '../ui/Field';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../providers/AppProviders';
import { useRest } from '../../hooks/useRest';
import { useDebounced } from '../../hooks/useDebounced';
import { rest, type Paged } from '../../lib/api';
import { cleanQuery, formatDate } from '../../lib/format';
import type { AdminJobRow, AdminStatsDto } from '../../types/rest';
import { ADMIN_PAGE_SIZE, JobStatusChip } from './constants';

interface JobsTabProps {
    stats: AdminStatsDto | undefined;
    onChanged: () => void;
    version: number;
}

const JobsTab = ({ stats, onChanged, version }: JobsTabProps) => {
    const toast = useToast();
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('all');
    const [page, setPage] = useState(1);
    const term = useDebounced(cleanQuery(search));

    const list = useRest<Paged<AdminJobRow>>('/admin/jobs', { search: term || undefined, status: status === 'all' ? undefined : status, page, pageSize: ADMIN_PAGE_SIZE, v: version });
    const [removing, setRemoving] = useState<AdminJobRow | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    const rows = list.data?.items ?? [];

    // `version` is part of the list query, so bumping it (onChanged) refetches the list. When the change took the last
    // row off a later page (deleted, or moved out of the status filter), step back one page first.
    const changed = (removesRow: boolean) => {
        if (removesRow && page > 1 && rows.length === 1) setPage(page - 1);
        onChanged();
    };

    const approve = async (job: AdminJobRow) => {
        setBusyId(job.id);
        const result = await rest(`/admin/jobs/${job.id}/approve`, { method: 'POST' });
        setBusyId(null);

        // 409 = somebody else approved it meanwhile: the list is stale, not the action wrong.
        if (!result.ok) {
            toast(result.message || 'Không thể duyệt bài đăng', 'error');
            if (result.status === 409) changed(status !== 'all');
            return;
        }
        toast('Đã duyệt bài đăng');
        changed(status !== 'all');
    };

    const close = async (job: AdminJobRow) => {
        setBusyId(job.id);
        const result = await rest(`/admin/jobs/${job.id}`, { method: 'PATCH', body: { status: 'closed' } });
        setBusyId(null);

        if (!result.ok) return toast(result.message || 'Không thể đóng bài đăng', 'error');
        toast('Đã đóng bài đăng');
        changed(status !== 'all');
    };

    const remove = async () => {
        if (!removing) return;
        setBusyId(removing.id);
        const result = await rest(`/admin/jobs/${removing.id}`, { method: 'DELETE' });
        setBusyId(null);
        setRemoving(null);

        if (!result.ok) return toast(result.message || 'Không thể xóa bài đăng', 'error');
        toast('Đã xóa bài đăng');
        changed(true);
    };

    const counts: Record<string, number | undefined> = stats
        ? { all: stats.totalJobs, active: stats.activeJobs, pending: stats.pendingJobs, closed: stats.totalJobs - stats.activeJobs - stats.pendingJobs }
        : {};
    const pill = (value: string, label: string) => {
        const count = counts[value];
        return count === undefined ? { value, label } : { value, label, count };
    };

    const jobs = rows;

    return (
        <>
            <PageHead title="Quản lý bài đăng" sub={list.data ? `${list.data.total} bài đăng` : undefined} />
            <div className="mb-4 flex flex-wrap items-center gap-3">
                <FilterPills
                    label="Lọc theo trạng thái"
                    value={status}
                    onChange={(value) => {
                        setStatus(value);
                        setPage(1);
                    }}
                    options={[pill('all', 'Tất cả'), pill('pending', 'Chờ duyệt'), pill('active', 'Đang tuyển'), pill('closed', 'Đã đóng')]}
                />
                <DenseInput
                    aria-label="Tìm tiêu đề hoặc công ty"
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder="Tìm tiêu đề, công ty"
                    className="ml-auto max-w-60"
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-12" />
                    <Skeleton className="h-64" />
                </div>
            ) : jobs.length === 0 ? (
                <EmptyState icon={ClipboardList} title="Không tìm thấy bài đăng" className="rounded-card border border-line bg-surface">
                    Thử đổi bộ lọc tìm kiếm.
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap>
                        <thead>
                            <tr>
                                {['Tiêu đề', 'Công ty', 'Danh mục', 'Địa điểm', 'Ứng viên', 'Trạng thái', 'Ngày đăng', 'Hành động'].map((h) => (
                                    <Th key={h}>{h}</Th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {jobs.map((j) => (
                                <tr key={j.id} className="hover:bg-cream">
                                    <Td className="max-w-56">
                                        <p className="truncate font-bold">{j.title}</p>
                                    </Td>
                                    <Td className="whitespace-nowrap text-muted">{j.company}</Td>
                                    <Td className="whitespace-nowrap text-muted">{j.categoryName || '—'}</Td>
                                    <Td className="whitespace-nowrap text-muted">{j.location}</Td>
                                    <Td className="tnum text-muted">{j.applicationCount}</Td>
                                    <Td>
                                        <JobStatusChip status={j.status} />
                                    </Td>
                                    <Td className="tnum whitespace-nowrap text-muted">{formatDate(j.createdAt)}</Td>
                                    <Td>
                                        <div className="flex gap-2">
                                            {j.status !== 'active' && (
                                                <Button variant="soft" size="sm" disabled={busyId === j.id} onClick={() => void approve(j)}>
                                                    <Check className="size-4" aria-hidden="true" />
                                                    Duyệt
                                                </Button>
                                            )}
                                            {j.status !== 'closed' && (
                                                <Button variant="outline" size="sm" disabled={busyId === j.id} onClick={() => void close(j)}>
                                                    <Ban className="size-4" aria-hidden="true" />
                                                    Đóng
                                                </Button>
                                            )}
                                            <Button variant="dangerSoft" size="sm" disabled={busyId === j.id} onClick={() => setRemoving(j)}>
                                                Xóa
                                            </Button>
                                        </div>
                                    </Td>
                                </tr>
                            ))}
                        </tbody>
                    </TableWrap>
                </div>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {removing && (
                <ConfirmDialog title="Xóa bài đăng?" confirmLabel="Xóa bài đăng" loading={busyId === removing.id} onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
                    Xóa bài đăng <strong className="text-ink">“{removing.title}”</strong> của <strong className="text-ink">{removing.company}</strong>? Hành động này không thể hoàn tác.
                    {removing.applicationCount > 0 && (
                        <>
                            {' '}
                            <strong className="text-ink">{removing.applicationCount} hồ sơ ứng tuyển</strong> của bài đăng này vẫn được giữ lại cho ứng viên và nhà tuyển dụng.
                        </>
                    )}
                </ConfirmDialog>
            )}
        </>
    );
};

export default JobsTab;
