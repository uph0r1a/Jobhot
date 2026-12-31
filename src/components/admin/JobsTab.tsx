import i18n from '../../i18n';
import { fromUrl, pageFromUrl, useUrlFilters } from '../../hooks/useUrlFilters';
import { useState, type FormEvent } from 'react';
import { ClipboardList, Check, Ban } from 'lucide-react';
import { PageHead, FilterPills, TableWrap, Th, SortTh, Td, ConfirmDialog } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Button from '../ui/Button';
import { DenseInput, TextArea } from '../ui/Field';
import Dialog from '../ui/Dialog';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useRest } from '../../hooks/useRest';
import { useDebounced } from '../../hooks/useDebounced';
import { rest } from '../../lib/api';
import { cleanQuery, formatDate } from '../../lib/format';
import type { AdminJobRow, AdminStatsDto } from '../../types/rest';
import { ADMIN_PAGE_SIZE, JOB_STATUS, JobStatusChip } from './constants';
import * as schemas from '../../lib/apiSchemas';
import BulkBar from './BulkBar';
import ExportButton from './ExportButton';
import type { AdminJobBody } from '../../lib/api.generated';

interface JobsTabProps {
    stats: AdminStatsDto | undefined;
    onChanged: () => void;
    version: number;
}

/** NEW-127: the codes of `JobScreening`. */
const SCREENING: Record<string, string> = {
    get fee_request() {
        return i18n.t('có thể yêu cầu ứng viên nộp tiền');
    },
    get messaging_only() {
        return i18n.t('chỉ liên hệ qua ứng dụng nhắn tin');
    },
    get salary_outlier() {
        return i18n.t('lương bất thường so với cấp bậc');
    },
};

const JobsTab = ({ stats, onChanged, version }: JobsTabProps) => {
    const toast = useToast();
    const [search, setSearch] = useState(() => fromUrl('q', ''));
    const [status, setStatus] = useState(() => fromUrl('status', 'all', ['all', 'archived', ...Object.keys(JOB_STATUS)]));
    const [page, setPage] = useState(pageFromUrl);
    const [sort, setSort] = useState(() => fromUrl('sort', '-created', ['title', '-title', 'company', '-company', 'applications', '-applications', 'created', '-created']));
    const term = useDebounced(cleanQuery(search));
    useUrlFilters({ q: [search, ''], status: [status, 'all'], sort: [sort, '-created'], page: [page, 1] });
    const sortBy = (value: string) => {
        setSort(value);
        setPage(1);
    };

    const list = useRest('/admin/jobs', schemas.paged(schemas.adminJob), {
        search: term || undefined,
        status: status === 'all' ? undefined : status,
        sort,
        page,
        pageSize: ADMIN_PAGE_SIZE,
        v: version,
    });
    const [removing, setRemoving] = useState<AdminJobRow | null>(null);
    const [rejecting, setRejecting] = useState<AdminJobRow | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    const rows = list.data?.items ?? [];
    const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());

    // `version` is part of the list query, so bumping it (onChanged) refetches the list. When the change took the last
    // row off a later page (deleted, or moved out of the status filter), step back one page first.
    const changed = (removesRow: boolean) => {
        if (removesRow && page > 1 && rows.length === 1) setPage(page - 1);
        onChanged();
    };

    const approve = async (job: AdminJobRow) => {
        setBusyId(job.id);
        const result = await rest(`/admin/jobs/${job.id}/approve`, { method: 'POST', query: { version: job.version } });
        setBusyId(null);

        // 409 = somebody else approved it meanwhile: the list is stale, not the action wrong.
        if (!result.ok) {
            toast(result.message || i18n.t('Không thể duyệt bài đăng'), 'error');
            if (result.status === 409) changed(status !== 'all');
            return;
        }
        toast(i18n.t('Đã duyệt bài đăng'));
        changed(status !== 'all');
    };

    const close = async (job: AdminJobRow) => {
        setBusyId(job.id);
        const result = await rest(`/admin/jobs/${job.id}`, { method: 'PATCH', body: { status: 'closed', version: job.version } satisfies AdminJobBody });
        setBusyId(null);

        if (!result.ok) {
            if (result.status === 409) changed(status !== 'all');
            return toast(result.message || i18n.t('Không thể đóng bài đăng'), 'error');
        }
        toast(i18n.t('Đã đóng bài đăng'));
        changed(status !== 'all');
    };

    const reopen = async (job: AdminJobRow) => {
        setBusyId(job.id);
        const result = await rest(`/admin/jobs/${job.id}/reopen`, { method: 'POST', query: { version: job.version } });
        setBusyId(null);

        if (!result.ok) {
            if (result.status === 409) changed(status !== 'all');
            return toast(result.message || i18n.t('Không thể mở lại bài đăng'), 'error');
        }
        toast(job.status === 'rejected' ? i18n.t('Đã đưa bài đăng về hàng chờ duyệt') : i18n.t('Đã mở lại bài đăng'));
        changed(status !== 'all');
    };

    const reject = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!rejecting) return;
        const reason = String(new FormData(event.currentTarget).get('reason')).trim();
        setBusyId(rejecting.id);
        const result = await rest(`/admin/jobs/${rejecting.id}/reject`, { method: 'POST', body: { reason, version: rejecting.version } });
        setBusyId(null);

        if (!result.ok) {
            // the posting changed: close the dialog, so the new text is read before deciding again
            if (result.status === 409) {
                setRejecting(null);
                changed(status !== 'all');
            }
            return toast(result.message || i18n.t('Không thể từ chối bài đăng'), 'error');
        }
        setRejecting(null);
        toast(i18n.t('Đã từ chối bài đăng và gửi lý do cho nhà tuyển dụng'));
        changed(status !== 'all');
    };

    const remove = async () => {
        if (!removing) return;
        setBusyId(removing.id);
        const result = await rest(`/admin/jobs/${removing.id}`, { method: 'DELETE' });
        setBusyId(null);
        setRemoving(null);

        if (!result.ok) return toast(result.message || i18n.t('Không thể xóa bài đăng'), 'error');
        toast(i18n.t('Đã xóa bài đăng'));
        changed(true);
    };

    const counts: Record<string, number | undefined> = stats ? { all: stats.totalJobs, active: stats.activeJobs, pending: stats.pendingJobs } : {};
    const pill = (value: string, label: string) => {
        const count = counts[value];
        return count === undefined ? { value, label } : { value, label, count };
    };

    const jobs = rows;
    // FEAT-11: the archive is read-only, so nothing in it can be chosen or acted on
    const archived = status === 'archived';
    // only rows on screen can be acted on, so a change of page or filter empties the choice
    const selected = archived ? [] : jobs.filter((job) => picked.has(job.id));
    const pick = (ids: number[], on: boolean) =>
        setPicked((old) => {
            const next = new Set(old);
            ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
            return next;
        });

    return (
        <>
            <PageHead
                title={i18n.t('Quản lý bài đăng')}
                sub={list.data ? i18n.t('{{total}} bài đăng', { total: list.data.total }) : undefined}
                action={
                    <ExportButton
                        path="/admin/jobs"
                        schema={schemas.adminJob}
                        query={{ search: term || undefined, status: status === 'all' ? undefined : status, sort }}
                        fileName="jobhot-bai-dang.csv"
                        columns={[
                            ['ID', (j) => j.id],
                            ['Tiêu đề', (j) => j.title],
                            ['Công ty', (j) => j.company],
                            ['Danh mục', (j) => j.categoryName],
                            ['Địa điểm', (j) => j.location],
                            ['Trạng thái', (j) => j.status],
                            ['Ứng viên', (j) => j.applicationCount],
                            ['Ngày đăng', (j) => j.createdAt],
                        ]}
                    />
                }
            />
            <div className="mb-4 flex flex-wrap items-center gap-3">
                <FilterPills
                    label={i18n.t('Lọc theo trạng thái')}
                    value={status}
                    onChange={(value) => {
                        setStatus(value);
                        // The moderation queue is worked from the oldest posting; every other view starts with the newest.
                        setSort(value === 'pending' ? 'created' : '-created');
                        setPage(1);
                    }}
                    options={[
                        pill('all', i18n.t('Tất cả')),
                        pill('pending', i18n.t('Chờ duyệt')),
                        pill('active', i18n.t('Đang tuyển')),
                        pill('closed', i18n.t('Đã đóng')),
                        pill('rejected', i18n.t('Bị từ chối')),
                        { value: 'archived', label: i18n.t('Lưu trữ') },
                    ]}
                />
                <DenseInput
                    aria-label={i18n.t('Tìm tiêu đề hoặc công ty')}
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder={i18n.t('Tìm tiêu đề, công ty')}
                    className="ml-auto max-w-60"
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-12" />
                    <Skeleton className="h-64" />
                </div>
            ) : jobs.length === 0 ? (
                <EmptyState icon={ClipboardList} title={i18n.t('Không tìm thấy bài đăng')} className="rounded-card border border-line bg-surface">
                    {i18n.t('Thử đổi bộ lọc tìm kiếm.')}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <BulkBar
                        selected={selected}
                        onDone={() => {
                            setPicked(new Set());
                            changed(true);
                        }}
                    />
                    <TableWrap sticky>
                        <thead>
                            <tr>
                                {!archived && (
                                    <Th>
                                        <label className="flex size-11 items-center justify-center">
                                            <span className="sr-only">{i18n.t('Chọn tất cả bài trên trang')}</span>
                                            <input
                                                type="checkbox"
                                                className="size-4"
                                                checked={selected.length === jobs.length}
                                                onChange={(event) =>
                                                    pick(
                                                        jobs.map((job) => job.id),
                                                        event.target.checked,
                                                    )
                                                }
                                            />
                                        </label>
                                    </Th>
                                )}
                                <SortTh column="title" sort={sort} onSort={sortBy}>
                                    {i18n.t('Tiêu đề')}
                                </SortTh>
                                <SortTh column="company" sort={sort} onSort={sortBy}>
                                    {i18n.t('Công ty')}
                                </SortTh>
                                <Th>{i18n.t('Danh mục')}</Th>
                                <Th>{i18n.t('Địa điểm')}</Th>
                                <SortTh column="applications" sort={sort} onSort={sortBy}>
                                    {i18n.t('Ứng viên')}
                                </SortTh>
                                <Th>{i18n.t('Trạng thái')}</Th>
                                <SortTh column="created" sort={sort} onSort={sortBy}>
                                    {i18n.t('Ngày đăng')}
                                </SortTh>
                                <Th>{i18n.t('Hành động')}</Th>
                            </tr>
                        </thead>
                        <tbody>
                            {jobs.map((j) => (
                                <tr key={j.id} className="hover:bg-cream">
                                    {!archived && (
                                        <Td>
                                            <label className="flex size-11 items-center justify-center">
                                                <span className="sr-only">{i18n.t('Chọn bài {{title}}', { title: j.title })}</span>
                                                <input type="checkbox" className="size-4" checked={picked.has(j.id)} onChange={(event) => pick([j.id], event.target.checked)} />
                                            </label>
                                        </Td>
                                    )}
                                    <Td className="max-w-56">
                                        <p className="truncate font-bold">{j.title}</p>
                                    </Td>
                                    <Td className="whitespace-nowrap text-muted">{j.company}</Td>
                                    <Td className="whitespace-nowrap text-muted">{j.categoryName || '—'}</Td>
                                    <Td className="whitespace-nowrap text-muted">{j.location}</Td>
                                    <Td className="tnum text-muted">{j.applicationCount}</Td>
                                    <Td>
                                        <JobStatusChip status={j.status} />
                                        {j.rejectReason && <p className="mt-1 max-w-56 text-[13px] text-muted">{j.rejectReason}</p>}
                                        {j.status === 'pending' && j.screeningFlags && (
                                            <p className="mt-1 max-w-56 text-[13px] font-semibold text-danger">
                                                {i18n.t('Cần xem kỹ:')}{' '}
                                                {j.screeningFlags
                                                    .split(',')
                                                    .map((flag) => SCREENING[flag] ?? flag)
                                                    .join(', ')}
                                            </p>
                                        )}
                                    </Td>
                                    <Td className="tnum whitespace-nowrap text-muted">{formatDate(j.createdAt)}</Td>
                                    <Td>
                                        <div className={archived ? 'hidden' : 'flex gap-2'}>
                                            {j.status === 'pending' && (
                                                <>
                                                    <Button variant="soft" size="sm" className="h-11 lg:h-9" disabled={busyId === j.id} onClick={() => void approve(j)}>
                                                        <Check className="size-4" aria-hidden="true" />
                                                        {i18n.t('Duyệt')}
                                                    </Button>
                                                    <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={busyId === j.id} onClick={() => setRejecting(j)}>
                                                        {i18n.t('Từ chối')}
                                                    </Button>
                                                </>
                                            )}
                                            {(j.status === 'closed' || j.status === 'rejected') && (
                                                <Button variant="soft" size="sm" className="h-11 lg:h-9" disabled={busyId === j.id} onClick={() => void reopen(j)}>
                                                    {i18n.t('Mở lại')}
                                                </Button>
                                            )}
                                            {j.status === 'active' && (
                                                <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={busyId === j.id} onClick={() => void close(j)}>
                                                    <Ban className="size-4" aria-hidden="true" />
                                                    {i18n.t('Đóng')}
                                                </Button>
                                            )}
                                            <Button variant="dangerSoft" size="sm" className="h-11 lg:h-9" disabled={busyId === j.id} onClick={() => setRemoving(j)}>
                                                {i18n.t('Xóa')}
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

            {rejecting && (
                <Dialog title={i18n.t('Từ chối bài đăng')} onClose={() => setRejecting(null)}>
                    <form onSubmit={(event) => void reject(event)} className="flex flex-col gap-4">
                        <p>{i18n.t('“{{title}}” của {{company}}. Nhà tuyển dụng sẽ nhận được lý do qua email.', { title: rejecting.title, company: rejecting.company })}</p>
                        <TextArea label={i18n.t('Lý do từ chối')} name="reason" rows={4} maxLength={500} required />
                        <Button type="submit" loading={busyId === rejecting.id}>
                            {i18n.t('Từ chối bài đăng')}
                        </Button>
                    </form>
                </Dialog>
            )}

            {removing && (
                <ConfirmDialog title={i18n.t('Xóa bài đăng?')} confirmLabel={i18n.t('Xóa bài đăng')} loading={busyId === removing.id} onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
                    {i18n.t('Xóa bài đăng')} <strong className="text-ink">“{removing.title}”</strong> {i18n.t('của')} <strong className="text-ink">{removing.company}</strong>
                    {i18n.t('? Hành động này không thể hoàn tác.')}
                    {removing.applicationCount > 0 && (
                        <>
                            {' '}
                            <strong className="text-ink">{i18n.t('{{applicationCount}} hồ sơ ứng tuyển', { applicationCount: removing.applicationCount })}</strong>{' '}
                            {i18n.t('của bài đăng này vẫn được giữ lại cho ứng viên và nhà tuyển dụng.')}
                        </>
                    )}
                </ConfirmDialog>
            )}
        </>
    );
};

export default JobsTab;
