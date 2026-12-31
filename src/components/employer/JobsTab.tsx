import i18n from '../../i18n';
import { useState } from 'react';
import { ClipboardList, Copy, Plus, Pencil, Trash2 } from 'lucide-react';
import { PageHead, FilterPills, ConfirmDialog, TableWrap, Th, Td } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Button from '../ui/Button';
import { EmptyState, ErrorState, Notice } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useRest } from '../../hooks/useRest';
import { useRestAll } from '../../hooks/useRestAll';
import { rest } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { EmployerJobDetail, EmployerJobSummary } from '../../types/rest';
import { JobStatusChip, PAGE_SIZE } from './constants';
import JobFormDialog from './JobFormDialog';
import * as schemas from '../../lib/apiSchemas';

const FILTERS = [
    {
        value: 'all',
        get label() {
            return i18n.t('Tất cả');
        },
    },
    {
        value: 'active',
        get label() {
            return i18n.t('Đang tuyển');
        },
    },
    {
        value: 'pending',
        get label() {
            return i18n.t('Chờ duyệt');
        },
    },
    {
        value: 'closed',
        get label() {
            return i18n.t('Đã đóng');
        },
    },
    {
        value: 'rejected',
        get label() {
            return i18n.t('Bị từ chối');
        },
    },
];

interface JobsTabProps {
    /** Called after anything changed so the parent can refresh its counters. */
    onChanged: () => void;
    version: number;
    /** Set while the company profile is incomplete (FEAT-28): posting is off and this opens the profile. */
    onCompleteProfile?: () => void;
}

const JobsTab = ({ onChanged, version, onCompleteProfile }: JobsTabProps) => {
    const toast = useToast();
    const [filter, setFilter] = useState('all');
    const [page, setPage] = useState(1);
    const list = useRest('/employer/jobs', schemas.paged(schemas.employerJobSummary), { status: filter === 'all' ? undefined : filter, page, pageSize: PAGE_SIZE, v: version });
    const categories = useRestAll('/categories', schemas.category);

    const [form, setForm] = useState<{ job: EmployerJobDetail | null; copyOf?: EmployerJobDetail } | null>(null);
    const [copyingId, setCopyingId] = useState<number | null>(null);
    const [removing, setRemoving] = useState<EmployerJobSummary | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    // NEW-174: `useRest` keeps the last answer while the next one is asked for, and after it fails. Remember what that answer was for, so it is never
    // shown as the answer to another filter or page.
    const [answered, setAnswered] = useState<{ filter: string; page: number } | null>(null);
    if (list.data && !list.loading && !list.error && (answered?.filter !== filter || answered.page !== page)) setAnswered({ filter, page });
    const sameFilter = answered?.filter === filter;
    // A failed refresh of exactly this view may keep its rows, marked as old.
    const stale = !!list.error && sameFilter && answered.page === page;
    const total = sameFilter ? list.data?.total : undefined;
    const data = sameFilter && (!list.error || stale) ? list.data : undefined;

    const jobs = data?.items ?? [];

    // `version` is part of the list query, so bumping it (onChanged) refetches the list. When the change took the last
    // row off a later page (deleted, or moved out of the active status filter), step back one page first.
    const changed = (removesRow: boolean) => {
        if (removesRow && page > 1 && jobs.length === 1) setPage(page - 1);
        onChanged();
    };

    // Editing and copying both need the whole posting, which the list does not carry.
    const loadJob = async (id: number) => {
        setBusyId(id);
        const result = await rest(`/employer/jobs/${id}`, { schema: schemas.employerJobDetail });
        setBusyId(null);

        if (!result.ok || !result.data) {
            toast(result.message || i18n.t('Không tải được tin tuyển dụng.'), 'error');
            return null;
        }
        return result.data;
    };

    const openEdit = async (job: EmployerJobSummary) => {
        const detail = await loadJob(job.id);
        if (detail) setForm({ job: detail });
    };

    // NEW-173: nothing is written here; the copy exists only once the employer submits the form, as a new posting.
    const openCopy = async (job: EmployerJobSummary) => {
        setCopyingId(job.id);
        const detail = await loadJob(job.id);
        setCopyingId(null);
        if (detail) setForm({ job: null, copyOf: detail });
    };

    const changeStatus = async (job: EmployerJobSummary, action: 'close' | 'reopen') => {
        setBusyId(job.id);
        const result = await rest(`/employer/jobs/${job.id}/${action}`, { method: 'POST' });
        setBusyId(null);

        if (!result.ok) return toast(result.message || i18n.t('Có lỗi xảy ra. Vui lòng thử lại.'), 'error');
        toast(action === 'close' ? i18n.t('Đã đóng tin tuyển dụng') : i18n.t('Đã mở lại tin'));
        changed(filter !== 'all');
    };

    const remove = async () => {
        if (!removing) return;
        setBusyId(removing.id);
        const result = await rest(`/employer/jobs/${removing.id}`, { method: 'DELETE' });
        setBusyId(null);
        setRemoving(null);

        if (!result.ok) return toast(result.message || i18n.t('Không thể xóa tin. Vui lòng thử lại.'), 'error');
        toast(i18n.t('Đã xóa tin tuyển dụng'));
        changed(true);
    };

    return (
        <>
            <PageHead
                title={i18n.t('Quản lý tin đăng')}
                sub={total === undefined ? undefined : i18n.t('{{total}} tin tuyển dụng', { total })}
                action={
                    <Button disabled={!!onCompleteProfile} onClick={() => setForm({ job: null })}>
                        <Plus className="size-4" aria-hidden="true" />
                        {i18n.t('Tạo tin mới')}
                    </Button>
                }
            />

            {onCompleteProfile && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4">
                    <p className="text-sm">{i18n.t('Hoàn thiện hồ sơ công ty (tên, địa chỉ, mô tả) để đăng tin.')}</p>
                    <Button variant="secondary" onClick={onCompleteProfile}>
                        {i18n.t('Cập nhật hồ sơ')}
                    </Button>
                </div>
            )}

            <div className="mb-5">
                <FilterPills
                    label={i18n.t('Lọc theo trạng thái')}
                    value={filter}
                    onChange={(value) => {
                        setFilter(value);
                        setPage(1);
                    }}
                    options={FILTERS}
                />
            </div>

            {stale && (
                <Notice className="mb-4">
                    <p>
                        {i18n.t('Không làm mới được. Danh sách dưới đây có thể đã cũ.')} {list.error}
                    </p>
                    <Button variant="secondary" size="sm" className="mt-2 h-11 lg:h-9" onClick={list.reload}>
                        {i18n.t('Thử lại')}
                    </Button>
                </Notice>
            )}

            {list.error && !data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                </div>
            ) : jobs.length === 0 ? (
                <EmptyState icon={ClipboardList} title={i18n.t('Chưa có tin tuyển dụng')} className="rounded-card border border-line bg-surface">
                    {filter === 'all' ? i18n.t('Nhấn “Tạo tin mới” để bắt đầu tuyển dụng.') : i18n.t('Không có tin nào ở trạng thái này.')}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap stack>
                        <thead>
                            <tr>
                                <Th>{i18n.t('Tin tuyển dụng')}</Th>
                                <Th>{i18n.t('Trạng thái')}</Th>
                                <Th>{i18n.t('Ứng viên')}</Th>
                                <Th>{i18n.t('Hạn nộp')}</Th>
                                <Th>{i18n.t('Thao tác')}</Th>
                            </tr>
                        </thead>
                        <tbody>
                            {jobs.map((job) => (
                                <tr key={job.id}>
                                    <Td>
                                        <p className="text-[15px] font-bold break-words">{job.title}</p>
                                        <p className="tnum mt-1 text-[13px] text-muted">{[job.salary, job.location, job.workType, job.level].filter(Boolean).join(' · ')}</p>
                                        <p className="tnum text-[13px] text-muted">
                                            {[job.categoryName, job.createdAt && i18n.t('Đăng ngày {{value}}', { value: formatDate(job.createdAt) })].filter(Boolean).join(' · ')}
                                        </p>
                                        {job.status === 'rejected' && (
                                            <p className="mt-1 max-w-72 text-[13px] text-danger">
                                                {i18n.t('Lý do từ chối: {{rejectReason}}. Hãy sửa tin rồi gửi duyệt lại.', { rejectReason: job.rejectReason })}
                                            </p>
                                        )}
                                        {job.status === 'pending' && <p className="mt-1 text-[13px] text-warn-ink">{i18n.t('Tin này chưa hiển thị công khai — đang chờ quản trị viên duyệt.')}</p>}
                                    </Td>
                                    <Td>
                                        <JobStatusChip status={job.status} />
                                    </Td>
                                    <Td className="tnum whitespace-nowrap">
                                        {job.applicationCount} <span className="@3xl:sr-only">{i18n.t('ứng viên')}</span>
                                    </Td>
                                    <Td className="tnum whitespace-nowrap">
                                        <span className="text-muted @3xl:hidden">{i18n.t('Hạn nộp:')} </span>
                                        {job.deadline ? formatDate(job.deadline) : '—'}
                                    </Td>
                                    <Td>
                                        <div className="flex flex-wrap gap-2 @3xl:flex-nowrap">
                                            {job.status === 'closed' || job.status === 'rejected' ? (
                                                <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={busyId === job.id} onClick={() => void changeStatus(job, 'reopen')}>
                                                    {job.status === 'rejected' ? i18n.t('Gửi duyệt lại') : i18n.t('Mở lại')}
                                                </Button>
                                            ) : (
                                                <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={busyId === job.id} onClick={() => void changeStatus(job, 'close')}>
                                                    {i18n.t('Đóng tin')}
                                                </Button>
                                            )}
                                            <Button
                                                variant="soft"
                                                size="sm"
                                                className="h-11 lg:h-9"
                                                loading={busyId === job.id && copyingId === null && form === null && removing === null}
                                                onClick={() => void openEdit(job)}
                                            >
                                                <Pencil className="size-4" aria-hidden="true" />
                                                {i18n.t('Sửa')}
                                            </Button>
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                className="h-11 lg:h-9"
                                                aria-label={i18n.t('Sao chép tin {{title}}', { title: job.title })}
                                                loading={copyingId === job.id}
                                                disabled={busyId === job.id}
                                                onClick={() => void openCopy(job)}
                                            >
                                                <Copy className="size-4" aria-hidden="true" />
                                                {i18n.t('Sao chép')}
                                            </Button>
                                            <Button
                                                variant="dangerSoft"
                                                size="sm"
                                                className="h-11 min-w-11 lg:h-9"
                                                aria-label={i18n.t('Xóa tin {{title}}', { title: job.title })}
                                                disabled={busyId === job.id}
                                                onClick={() => setRemoving(job)}
                                            >
                                                <Trash2 className="size-4" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </Td>
                                </tr>
                            ))}
                        </tbody>
                    </TableWrap>
                </div>
            )}

            {total !== undefined && <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} disabled={list.loading} />}

            {form && (
                <JobFormDialog
                    job={form.job}
                    copyOf={form.copyOf}
                    categories={categories.data ?? []}
                    onClose={() => setForm(null)}
                    onSaved={(created, status) => {
                        setForm(null);
                        const waiting = status === 'pending' ? i18n.t(' — đang chờ quản trị viên duyệt') : '';
                        toast((created ? i18n.t('Đã đăng tin') : i18n.t('Đã lưu thay đổi')) + waiting);
                        if (created) setFilter('all');
                        if (created) setPage(1);
                        changed(false);
                    }}
                />
            )}

            {removing && (
                <ConfirmDialog title={i18n.t('Xóa tin tuyển dụng?')} confirmLabel={i18n.t('Xóa')} loading={busyId === removing.id} onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
                    {i18n.t('Bạn sắp xóa')} <strong className="text-ink">“{removing.title}”</strong>
                    {i18n.t('. Hành động này không thể hoàn tác.')}
                    {removing.applicationCount > 0 && i18n.t(' Tin đã có ứng viên không thể xóa — hãy đóng tin thay vì xóa.')}
                </ConfirmDialog>
            )}
        </>
    );
};

export default JobsTab;
