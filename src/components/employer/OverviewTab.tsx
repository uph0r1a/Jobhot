import i18n from '../../i18n';
import { ClipboardList, Users, Sparkles, Star } from 'lucide-react';
import { PageHead, Panel, StatCard, LinkButton } from '../dashboard/kit';
import Avatar from '../ui/Avatar';
import { ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import { formatDate } from '../../lib/format';
import type { EmployerSummary } from '../../types/rest';
import { CandidateStatusChip, JobStatusChip } from './constants';
import * as schemas from '../../lib/apiSchemas';

interface OverviewTabProps {
    summary: EmployerSummary | undefined;
    summaryError: string;
    onRetrySummary: () => void;
    onJobs: () => void;
    onCandidates: () => void;
    /** Changes whenever a job or application was modified, so the recent lists refresh. */
    version: number;
}

const OverviewTab = ({ summary, summaryError, onRetrySummary, onJobs, onCandidates, version }: OverviewTabProps) => {
    const jobs = useRest('/employer/jobs', schemas.paged(schemas.employerJobSummary), { page: 1, pageSize: 3, v: version });
    const applicants = useRest('/employer/applications', schemas.paged(schemas.applicant), { page: 1, pageSize: 4, v: version });

    if (summaryError) return <ErrorState message={summaryError} onRetry={onRetrySummary} className="rounded-card border border-line bg-surface" />;

    const stats = [
        { label: i18n.t('Tin đang tuyển'), value: summary?.activeJobs, icon: ClipboardList },
        { label: i18n.t('Tổng ứng viên'), value: summary?.totalApplicants, icon: Users },
        { label: i18n.t('Ứng viên mới'), value: summary?.newApplicants, icon: Sparkles },
        { label: i18n.t('Tiềm năng'), value: summary?.shortlistedApplicants, icon: Star },
    ];

    return (
        <>
            <PageHead
                title={i18n.t('Tổng quan')}
                sub={summary && summary.pendingJobs > 0 ? i18n.t('{{pendingJobs}} tin đang chờ quản trị viên duyệt.', { pendingJobs: summary.pendingJobs }) : i18n.t('Tình hình tuyển dụng của bạn.')}
            />
            <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
                {stats.map((stat) => (
                    <StatCard key={stat.label} {...stat} />
                ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
                <Panel title={i18n.t('Tin tuyển dụng gần đây')} action={<LinkButton onClick={onJobs}>{i18n.t('Xem tất cả')}</LinkButton>}>
                    {jobs.error ? (
                        <ErrorState message={jobs.error} onRetry={jobs.reload} className="py-6" />
                    ) : !jobs.data ? (
                        <Skeleton className="h-32" />
                    ) : jobs.data.items.length === 0 ? (
                        <p className="py-4 text-sm text-muted">{i18n.t('Chưa có tin nào.')}</p>
                    ) : (
                        <ul className="divide-y divide-line">
                            {jobs.data.items.map((job) => (
                                <li key={job.id} className="flex items-center justify-between gap-3 py-3">
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-bold">{job.title}</p>
                                        <p className="tnum text-xs text-muted">
                                            {job.applicationCount} {i18n.t('ứng viên ·')} {formatDate(job.createdAt)}
                                        </p>
                                    </div>
                                    <JobStatusChip status={job.status} />
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>

                <Panel title={i18n.t('Ứng viên mới nhất')} action={<LinkButton onClick={onCandidates}>{i18n.t('Xem tất cả')}</LinkButton>}>
                    {applicants.error ? (
                        <ErrorState message={applicants.error} onRetry={applicants.reload} className="py-6" />
                    ) : !applicants.data ? (
                        <Skeleton className="h-32" />
                    ) : applicants.data.items.length === 0 ? (
                        <p className="py-4 text-sm text-muted">{i18n.t('Chưa có ứng viên nào.')}</p>
                    ) : (
                        <ul className="divide-y divide-line">
                            {applicants.data.items.map((candidate) => (
                                <li key={candidate.applicationId} className="flex items-center justify-between gap-3 py-3">
                                    <div className="flex min-w-0 items-center gap-3">
                                        <Avatar name={candidate.fullName} size="sm" />
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-bold">{candidate.fullName}</p>
                                            <p className="truncate text-xs text-muted">{candidate.jobTitle}</p>
                                        </div>
                                    </div>
                                    <CandidateStatusChip status={candidate.status} />
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>
            </div>
        </>
    );
};

export default OverviewTab;
