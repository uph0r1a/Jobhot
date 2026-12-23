import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Users } from 'lucide-react';
import { PageHead } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import { DenseSelect } from '../ui/Field';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../providers/AppProviders';
import { useRest } from '../../hooks/useRest';
import { rest, type Paged } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { ApplicationStatus } from '../../types/api';
import type { Applicant, EmployerJobSummary } from '../../types/rest';
import CandidateDialog, { splitSkills } from './CandidateDialog';
import { CANDIDATE_STATUS, CandidateStatusChip, PAGE_SIZE } from './constants';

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

    // The job filter lists the employer's own postings (most recent 100 — enough for a filter, not a full export).
    const jobs = useRest<Paged<EmployerJobSummary>>('/employer/jobs', { page: 1, pageSize: 100, v: version });
    const list = useRest<Paged<Applicant>>('/employer/applications', {
        jobId: filterJob === 'all' ? undefined : filterJob,
        status: filterStatus === 'all' ? undefined : filterStatus,
        page,
        pageSize: PAGE_SIZE,
        v: version,
    });

    const changeStatus = async (candidate: Applicant, status: ApplicationStatus) => {
        if (status === candidate.status) return;

        setSavingId(candidate.applicationId);
        const result = await rest(`/employer/applications/${candidate.applicationId}`, { method: 'PATCH', body: { status } });
        setSavingId(null);

        if (!result.ok) return toast(result.message || 'Không cập nhật được trạng thái. Vui lòng thử lại.', 'error');
        toast(`Đã chuyển sang “${CANDIDATE_STATUS[status].label}”`);
        // A status change can take the row out of a filtered list; if it was the last row of a later page, step back.
        if (filterStatus !== 'all' && page > 1 && (list.data?.items.length ?? 0) === 1) setPage(page - 1);
        onChanged();
    };

    const candidates = list.data?.items ?? [];

    return (
        <>
            <PageHead title="Quản lý ứng viên" sub={list.data ? `${list.data.total} ứng viên` : undefined} />
            <div className="mb-5 flex flex-wrap gap-3">
                <DenseSelect
                    aria-label="Lọc theo tin đăng"
                    value={filterJob}
                    onChange={(event) => {
                        setFilterJob(event.target.value);
                        setPage(1);
                    }}
                    className="min-w-52"
                >
                    <option value="all">Tất cả tin đăng</option>
                    {(jobs.data?.items ?? []).map((job) => (
                        <option key={job.id} value={job.id}>
                            {job.title.length > 40 ? `${job.title.slice(0, 40)}…` : job.title}
                        </option>
                    ))}
                </DenseSelect>
                <DenseSelect
                    aria-label="Lọc theo trạng thái"
                    value={filterStatus}
                    onChange={(event) => {
                        setFilterStatus(event.target.value);
                        setPage(1);
                    }}
                    className="min-w-44"
                >
                    <option value="all">Tất cả trạng thái</option>
                    {Object.entries(CANDIDATE_STATUS).map(([key, value]) => (
                        <option key={key} value={key}>
                            {value.label}
                        </option>
                    ))}
                </DenseSelect>
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                    <Skeleton className="h-24" />
                </div>
            ) : candidates.length === 0 ? (
                <EmptyState icon={Users} title="Chưa có ứng viên" className="rounded-card border border-line bg-surface">
                    Ứng viên sẽ xuất hiện ở đây khi họ nộp hồ sơ.
                </EmptyState>
            ) : (
                <ul className={list.loading ? 'flex flex-col gap-3 opacity-60' : 'flex flex-col gap-3'} aria-busy={list.loading}>
                    {candidates.map((candidate) => (
                        <li key={candidate.applicationId} className="rounded-card border border-line bg-surface p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex min-w-0 flex-1 gap-3">
                                    <Avatar name={candidate.fullName} />
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-[15px] font-bold">{candidate.fullName}</span>
                                            <CandidateStatusChip status={candidate.status} />
                                            {candidate.status !== 'withdrawn' && (
                                                <Link className="text-sm font-semibold text-ember-deep focus-ring" to={`/messages?application=${candidate.applicationId}`}>
                                                    Nhắn tin
                                                </Link>
                                            )}
                                        </div>
                                        <p className="mt-0.5 text-[13px] text-muted">
                                            {candidate.position || 'Chưa cập nhật vị trí'}
                                            {candidate.experience && <> · {candidate.experience}</>}
                                        </p>
                                        <p className="text-[13px] text-muted">
                                            Ứng tuyển: <span className="text-ink">{candidate.jobTitle}</span> · {formatDate(candidate.appliedAt)}
                                        </p>
                                        {splitSkills(candidate.skills).length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-1.5">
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
                                <div className="flex shrink-0 items-center gap-2">
                                    <DenseSelect
                                        aria-label={`Trạng thái của ${candidate.fullName}`}
                                        value={candidate.status}
                                        disabled={savingId === candidate.applicationId}
                                        onChange={(event) => void changeStatus(candidate, event.target.value as ApplicationStatus)}
                                    >
                                        {Object.entries(CANDIDATE_STATUS)
                                            .filter(([key]) => key !== 'withdrawn' || candidate.status === 'withdrawn')
                                            .map(([key, value]) => (
                                                <option key={key} value={key}>
                                                    {value.label}
                                                </option>
                                            ))}
                                    </DenseSelect>
                                    <Button variant="soft" size="sm" className="h-10" onClick={() => setView(candidate)}>
                                        Xem hồ sơ
                                    </Button>
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {view && <CandidateDialog candidate={view} onClose={() => setView(null)} />}
        </>
    );
};

export default CandidatesTab;
