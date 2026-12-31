import i18n from '../../i18n';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Users } from 'lucide-react';
import { PageHead, TableWrap, Th, Td } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import { DenseSelect } from '../ui/Field';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { ApplicationStatus } from '../../types/api';
import type { Applicant } from '../../types/rest';
import CandidateDialog, { splitSkills } from './CandidateDialog';
import { CANDIDATE_STATUS, PAGE_SIZE } from './constants';
import * as schemas from '../../lib/apiSchemas';
import { bulkStatusDto, type BulkStatusBody, type StatusBody } from '../../lib/api.generated';

interface CandidatesTabProps {
    onChanged: () => void;
    version: number;
}

const CandidatesTab = ({ onChanged, version }: CandidatesTabProps) => {
    const toast = useToast();
    const [filterJob, setFilterJob] = useState('all');
    const [filterStatus, setFilterStatus] = useState('all');
    const [page, setPage] = useState(1);
    const [view, setView] = useState<Applicant | null>(null);
    const [savingId, setSavingId] = useState<number | null>(null);
    const [draft, setDraft] = useState('');
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState('newest');
    const [picked, setPicked] = useState<number[]>([]);
    const [bulkStatus, setBulkStatus] = useState<ApplicationStatus>('reviewing');
    const [bulkBusy, setBulkBusy] = useState(false);

    // The job filter lists the employer's own postings (most recent 100 — enough for a filter, not a full export).
    const jobs = useRest('/employer/jobs', schemas.paged(schemas.employerJobSummary), { page: 1, pageSize: 100, v: version });
    const list = useRest('/employer/applications', schemas.paged(schemas.applicant), {
        jobId: filterJob === 'all' ? undefined : filterJob,
        status: filterStatus === 'all' ? undefined : filterStatus,
        search: search || undefined,
        sort: sort === 'newest' ? undefined : sort,
        page,
        pageSize: PAGE_SIZE,
        v: version,
    });

    const changeStatus = async (candidate: Applicant, status: ApplicationStatus) => {
        if (status === candidate.status) return;

        setSavingId(candidate.applicationId);
        const result = await rest(`/employer/applications/${candidate.applicationId}`, { method: 'PATCH', body: { status } satisfies StatusBody });
        setSavingId(null);

        if (!result.ok) return toast(result.message || i18n.t('Không cập nhật được trạng thái. Vui lòng thử lại.'), 'error');
        toast(i18n.t('Đã chuyển sang “{{label}}”', { label: CANDIDATE_STATUS[status].label }));
        // A status change can take the row out of a filtered list; if it was the last row of a later page, step back.
        if (filterStatus !== 'all' && page > 1 && (list.data?.items.length ?? 0) === 1) setPage(page - 1);
        onChanged();
    };

    const candidates = list.data?.items ?? [];
    const selectable = candidates.filter((c) => c.status !== 'withdrawn').map((c) => c.applicationId);
    // only rows on screen count, so a change of page or filter never acts on something hidden
    const selected = picked.filter((id) => selectable.includes(id));

    const applyBulk = async () => {
        setBulkBusy(true);
        const result = await rest('/employer/applications/status', { method: 'POST', body: { ids: selected, status: bulkStatus } satisfies BulkStatusBody, schema: bulkStatusDto });
        setBulkBusy(false);

        if (!result.ok) return toast(result.message || i18n.t('Không cập nhật được. Vui lòng thử lại.'), 'error');
        const { changed, skipped } = result.data!;
        toast(i18n.t('Đã cập nhật {{changed}} đơn{{value}}', { changed, value: skipped ? i18n.t(', bỏ qua {{skipped}}', { skipped }) : '' }));
        setPicked([]);
        if (filterStatus !== 'all') setPage(1);
        onChanged();
    };

    return (
        <>
            <PageHead title={i18n.t('Quản lý ứng viên')} sub={list.data ? i18n.t('{{total}} ứng viên', { total: list.data.total }) : undefined} />
            <div className="mb-5 flex flex-wrap gap-3">
                <DenseSelect
                    aria-label={i18n.t('Lọc theo tin đăng')}
                    value={filterJob}
                    onChange={(event) => {
                        setFilterJob(event.target.value);
                        setPage(1);
                    }}
                    className="min-w-52"
                >
                    <option value="all">{i18n.t('Tất cả tin đăng')}</option>
                    {(jobs.data?.items ?? []).map((job) => (
                        <option key={job.id} value={job.id}>
                            {job.title.length > 40 ? `${job.title.slice(0, 40)}…` : job.title}
                        </option>
                    ))}
                </DenseSelect>
                <DenseSelect
                    aria-label={i18n.t('Lọc theo trạng thái')}
                    value={filterStatus}
                    onChange={(event) => {
                        setFilterStatus(event.target.value);
                        setPage(1);
                    }}
                    className="min-w-44"
                >
                    <option value="all">{i18n.t('Tất cả trạng thái')}</option>
                    {Object.entries(CANDIDATE_STATUS).map(([key, value]) => (
                        <option key={key} value={key}>
                            {value.label}
                        </option>
                    ))}
                </DenseSelect>
                <DenseSelect
                    aria-label={i18n.t('Sắp xếp')}
                    value={sort}
                    onChange={(event) => {
                        setSort(event.target.value);
                        setPage(1);
                    }}
                    className="min-w-40"
                >
                    <option value="newest">{i18n.t('Mới nhất')}</option>
                    <option value="oldest">{i18n.t('Cũ nhất')}</option>
                    <option value="name">{i18n.t('Theo tên')}</option>
                </DenseSelect>
                <form
                    className="flex gap-2"
                    role="search"
                    onSubmit={(event) => {
                        event.preventDefault();
                        setSearch(draft.trim());
                        setPage(1);
                    }}
                >
                    <input
                        type="search"
                        aria-label={i18n.t('Tìm ứng viên')}
                        placeholder={i18n.t('Tên, email, kỹ năng')}
                        maxLength={100}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        className="min-h-11 rounded-control border border-line bg-surface px-3 text-sm focus-ring"
                    />
                    <Button type="submit" variant="secondary" size="sm" className="h-11">
                        {i18n.t('Tìm')}
                    </Button>
                </form>
            </div>

            {selected.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-3 rounded-control bg-sunken px-4 py-3 text-sm">
                    <span className="font-semibold">{i18n.t('Đã chọn {{length}}', { length: selected.length })}</span>
                    <DenseSelect aria-label={i18n.t('Trạng thái mới cho đơn đã chọn')} value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value as ApplicationStatus)}>
                        {Object.entries(CANDIDATE_STATUS)
                            .filter(([key]) => key !== 'withdrawn')
                            .map(([key, value]) => (
                                <option key={key} value={key}>
                                    {value.label}
                                </option>
                            ))}
                    </DenseSelect>
                    <Button size="sm" className="h-11" loading={bulkBusy} onClick={() => void applyBulk()}>
                        {i18n.t('Áp dụng')}
                    </Button>
                </div>
            )}

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                </div>
            ) : candidates.length === 0 ? (
                <EmptyState icon={Users} title={i18n.t('Chưa có ứng viên')} className="rounded-card border border-line bg-surface">
                    {i18n.t('Ứng viên sẽ xuất hiện ở đây khi họ nộp hồ sơ.')}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap stack>
                        <thead>
                            <tr>
                                <Th>
                                    <label className="inline-flex min-h-11 items-center gap-2">
                                        <input
                                            type="checkbox"
                                            className="size-5"
                                            aria-label={i18n.t('Chọn tất cả trên trang')}
                                            checked={selectable.length > 0 && selected.length === selectable.length}
                                            disabled={selectable.length === 0}
                                            onChange={(event) => setPicked(event.target.checked ? selectable : [])}
                                        />
                                        {i18n.t('Ứng viên')}
                                    </label>
                                </Th>
                                <Th>{i18n.t('Vị trí ứng tuyển')}</Th>
                                <Th>{i18n.t('Trạng thái')}</Th>
                                <Th>{i18n.t('Thao tác')}</Th>
                            </tr>
                        </thead>
                        <tbody>
                            {candidates.map((candidate) => (
                                <tr key={candidate.applicationId}>
                                    <Td>
                                        <div className="flex min-w-0 gap-3">
                                            {candidate.status !== 'withdrawn' && (
                                                <label className="flex size-11 shrink-0 items-center justify-center">
                                                    <input
                                                        type="checkbox"
                                                        className="size-5"
                                                        aria-label={i18n.t('Chọn {{fullName}}', { fullName: candidate.fullName })}
                                                        checked={selected.includes(candidate.applicationId)}
                                                        onChange={(event) =>
                                                            setPicked(event.target.checked ? [...selected, candidate.applicationId] : selected.filter((id) => id !== candidate.applicationId))
                                                        }
                                                    />
                                                </label>
                                            )}
                                            <Avatar name={candidate.fullName} />
                                            <div className="min-w-0">
                                                <p className="text-[15px] font-bold break-words">{candidate.fullName}</p>
                                                <p className="text-[13px] text-muted">
                                                    {candidate.position || i18n.t('Chưa cập nhật vị trí')}
                                                    {candidate.experience && <> · {candidate.experience}</>}
                                                </p>
                                                {splitSkills(candidate.skills).length > 0 && (
                                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                        {splitSkills(candidate.skills)
                                                            .slice(0, 3)
                                                            .map((skill) => (
                                                                <Chip key={skill} tone="sunken" className="px-2.5 py-1 text-xs">
                                                                    {skill}
                                                                </Chip>
                                                            ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </Td>
                                    <Td>
                                        <p className="break-words">{candidate.jobTitle}</p>
                                        <p className="tnum text-[13px] text-muted">{formatDate(candidate.appliedAt)}</p>
                                    </Td>
                                    <Td>
                                        <DenseSelect
                                            aria-label={i18n.t('Trạng thái của {{fullName}}', { fullName: candidate.fullName })}
                                            value={candidate.status}
                                            disabled={savingId === candidate.applicationId || candidate.status === 'withdrawn'}
                                            onChange={(event) => void changeStatus(candidate, event.target.value as ApplicationStatus)}
                                            className="min-w-40"
                                        >
                                            {Object.entries(CANDIDATE_STATUS)
                                                .filter(([key]) => key !== 'withdrawn' || candidate.status === 'withdrawn')
                                                .map(([key, value]) => (
                                                    <option key={key} value={key}>
                                                        {value.label}
                                                    </option>
                                                ))}
                                        </DenseSelect>
                                    </Td>
                                    <Td>
                                        <div className="flex flex-wrap items-center gap-3">
                                            <Button variant="soft" size="sm" className="h-11 lg:h-10" onClick={() => setView(candidate)}>
                                                {i18n.t('Xem hồ sơ')}
                                            </Button>
                                            {candidate.status !== 'withdrawn' && (
                                                <Link
                                                    className="inline-flex min-h-11 items-center text-sm font-semibold text-ember-deep focus-ring"
                                                    to={`/messages?application=${candidate.applicationId}`}
                                                >
                                                    {i18n.t('Nhắn tin')}
                                                </Link>
                                            )}
                                        </div>
                                    </Td>
                                </tr>
                            ))}
                        </tbody>
                    </TableWrap>
                </div>
            )}

            {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {view && <CandidateDialog candidate={view} onClose={() => setView(null)} onSaved={list.reload} />}
        </>
    );
};

export default CandidatesTab;
