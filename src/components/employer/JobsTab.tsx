import { useState } from 'react';
import { ClipboardList, Plus, Pencil, Trash2 } from 'lucide-react';
import { PageHead, FilterPills, ConfirmDialog } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Button from '../ui/Button';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../providers/AppProviders';
import { useRest } from '../../hooks/useRest';
import { useRestAll } from '../../hooks/useRestAll';
import { rest, type Paged } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { CategoryOption, EmployerJobDetail, EmployerJobSummary } from '../../types/rest';
import { JobStatusChip, PAGE_SIZE } from './constants';
import JobFormDialog from './JobFormDialog';

const FILTERS = [
    { value: 'all', label: 'Tất cả' },
    { value: 'active', label: 'Đang tuyển' },
    { value: 'pending', label: 'Chờ duyệt' },
    { value: 'closed', label: 'Đã đóng' },
];

interface JobsTabProps {
    /** Called after anything changed so the parent can refresh its counters. */
    onChanged: () => void;
    version: number;
}

const JobsTab = ({ onChanged, version }: JobsTabProps) => {
    const toast = useToast();
    const [filter, setFilter] = useState('all');
    const [page, setPage] = useState(1);
    const list = useRest<Paged<EmployerJobSummary>>('/employer/jobs', { status: filter === 'all' ? undefined : filter, page, pageSize: PAGE_SIZE, v: version });
    const categories = useRestAll<CategoryOption>('/categories');

    const [form, setForm] = useState<{ job: EmployerJobDetail | null } | null>(null);
    const [removing, setRemoving] = useState<EmployerJobSummary | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    const jobs = list.data?.items ?? [];

    // `version` is part of the list query, so bumping it (onChanged) refetches the list. When the change took the last
    // row off a later page (deleted, or moved out of the active status filter), step back one page first.
    const changed = (removesRow: boolean) => {
        if (removesRow && page > 1 && jobs.length === 1) setPage(page - 1);
        onChanged();
    };

    const openEdit = async (job: EmployerJobSummary) => {
        setBusyId(job.id);
        const result = await rest<EmployerJobDetail>(`/employer/jobs/${job.id}`);
        setBusyId(null);

        if (!result.ok || !result.data) return toast(result.message || 'Không tải được tin tuyển dụng.', 'error');
        setForm({ job: result.data });
    };

    const changeStatus = async (job: EmployerJobSummary, action: 'close' | 'reopen') => {
        setBusyId(job.id);
        const result = await rest(`/employer/jobs/${job.id}/${action}`, { method: 'POST' });
        setBusyId(null);

        if (!result.ok) return toast(result.message || 'Có lỗi xảy ra. Vui lòng thử lại.', 'error');
        toast(action === 'close' ? 'Đã đóng tin tuyển dụng' : 'Đã mở lại tin, đang chờ quản trị viên duyệt');
        changed(filter !== 'all');
    };

    const remove = async () => {
        if (!removing) return;
        setBusyId(removing.id);
        const result = await rest(`/employer/jobs/${removing.id}`, { method: 'DELETE' });
        setBusyId(null);
        setRemoving(null);

        if (!result.ok) return toast(result.message || 'Không thể xóa tin. Vui lòng thử lại.', 'error');
        toast('Đã xóa tin tuyển dụng');
        changed(true);
    };

    return (
        <>
            <PageHead
                title="Quản lý tin đăng"
                sub={list.data ? `${list.data.total} tin tuyển dụng` : undefined}
                action={
                    <Button onClick={() => setForm({ job: null })}>
                        <Plus className="size-4" aria-hidden="true" />
                        Tạo tin mới
                    </Button>
                }
            />

            <div className="mb-5">
                <FilterPills
                    label="Lọc theo trạng thái"
                    value={filter}
                    onChange={(value) => {
                        setFilter(value);
                        setPage(1);
                    }}
                    options={FILTERS}
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                </div>
            ) : jobs.length === 0 ? (
                <EmptyState icon={ClipboardList} title="Chưa có tin tuyển dụng" className="rounded-card border border-line bg-surface">
                    {filter === 'all' ? 'Nhấn “Tạo tin mới” để bắt đầu tuyển dụng.' : 'Không có tin nào ở trạng thái này.'}
                </EmptyState>
            ) : (
                <ul className={list.loading ? 'flex flex-col gap-3 opacity-60' : 'flex flex-col gap-3'} aria-busy={list.loading}>
                    {jobs.map((job) => (
                        <li key={job.id} className="rounded-card border border-line bg-surface p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-[15px]">{job.title}</h3>
                                        <JobStatusChip status={job.status} />
                                    </div>
                                    <p className="tnum mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
                                        {job.salary && <span>{job.salary}</span>}
                                        <span>{job.location}</span>
                                        <span>{job.workType}</span>
                                        <span>{job.level}</span>
                                        <span>Hạn nộp: {job.deadline ? formatDate(job.deadline) : '—'}</span>
                                        <span>{job.applicationCount} ứng viên</span>
                                    </p>
                                    {job.status === 'pending' && <p className="mt-2 text-[13px] text-warn-ink">Tin này chưa hiển thị công khai — đang chờ quản trị viên duyệt.</p>}
                                </div>
                                <div className="flex shrink-0 flex-wrap gap-2">
                                    {job.status === 'closed' ? (
                                        <Button variant="outline" size="sm" disabled={busyId === job.id} onClick={() => void changeStatus(job, 'reopen')}>
                                            Mở lại
                                        </Button>
                                    ) : (
                                        <Button variant="outline" size="sm" disabled={busyId === job.id} onClick={() => void changeStatus(job, 'close')}>
                                            Đóng tin
                                        </Button>
                                    )}
                                    <Button variant="soft" size="sm" loading={busyId === job.id && form === null && removing === null} onClick={() => void openEdit(job)}>
                                        <Pencil className="size-4" aria-hidden="true" />
                                        Sửa
                                    </Button>
                                    <Button variant="dangerSoft" size="sm" aria-label={`Xóa tin ${job.title}`} disabled={busyId === job.id} onClick={() => setRemoving(job)}>
                                        <Trash2 className="size-4" aria-hidden="true" />
                                    </Button>
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {form && (
                <JobFormDialog
                    job={form.job}
                    categories={categories.data ?? []}
                    onClose={() => setForm(null)}
                    onSaved={(created) => {
                        setForm(null);
                        toast(created ? 'Đã đăng tin — đang chờ quản trị viên duyệt' : 'Đã lưu thay đổi');
                        if (created) setFilter('all');
                        if (created) setPage(1);
                        changed(false);
                    }}
                />
            )}

            {removing && (
                <ConfirmDialog title="Xóa tin tuyển dụng?" confirmLabel="Xóa" loading={busyId === removing.id} onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
                    Bạn sắp xóa <strong className="text-ink">“{removing.title}”</strong>. Hành động này không thể hoàn tác.
                    {removing.applicationCount > 0 && ' Tin đã có ứng viên không thể xóa — hãy đóng tin thay vì xóa.'}
                </ConfirmDialog>
            )}
        </>
    );
};

export default JobsTab;
