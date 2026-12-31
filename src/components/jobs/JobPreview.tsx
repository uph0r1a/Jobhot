import i18n from '../../i18n';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CompanyAvatar from '../ui/CompanyAvatar';
import Chip from '../ui/Chip';
import RichText, { InlineText } from '../ui/RichText';
import { JobListSkeleton } from '../ui/Skeleton';
import { ErrorState } from '../ui/States';
import { fetchJob } from '../../lib/jobs';
import { jobPath } from '../../lib/jobUrl';
import { listItems } from '../../lib/richText';
import { deadlineLabel, isPastDeadline } from '../../lib/format';
import type { Job } from '../../types/api';

const SECTIONS = [
    {
        field: 'responsibilities',
        get title() {
            return i18n.t('Trách nhiệm công việc');
        },
    },
    {
        field: 'requirements',
        get title() {
            return i18n.t('Yêu cầu');
        },
    },
    {
        field: 'benefits',
        get title() {
            return i18n.t('Quyền lợi');
        },
    },
] as const;

/** The right pane of the job search on wide screens (UI-08). Applying, sharing and reporting stay on the job's own page. */
const JobPreview = ({ id }: { id: number | string }) => {
    // the answer keeps the id it belongs to, so a slow or stale one is never shown under another job's selection
    const [answer, setAnswer] = useState<{ id: number | string; job?: Job; message?: string } | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let current = true;
        void fetchJob(id).then(({ job, message }) => {
            if (current) setAnswer({ id, job, message });
        });
        return () => {
            current = false;
        };
    }, [id, attempt]);

    const retry = useCallback(() => {
        setAnswer(null);
        setAttempt((count) => count + 1);
    }, []);

    if (!answer || answer.id !== id) return <JobListSkeleton />;
    const { job } = answer;
    if (!job) return <ErrorState message={answer.message || i18n.t('Không tải được công việc này.')} onRetry={retry} />;

    const deadline = deadlineLabel(job);

    return (
        <article className="text-ink">
            <div className="flex gap-3.5">
                <CompanyAvatar name={job.company} logo={job.logo} />
                <div className="min-w-0">
                    <h2 className="text-2xl">{job.title}</h2>
                    <p className="text-sm text-muted">
                        {job.company}
                        {job.location && <> · {job.location}</>}
                    </p>
                </div>
            </div>
            {job.salary && <p className="tnum mt-4 text-lg font-bold">{job.salary}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                {job.work_type && <Chip>{job.work_type}</Chip>}
                {job.level && <Chip>{job.level}</Chip>}
                {deadline && <Chip tone={isPastDeadline(job) ? 'neutral' : 'warn'}>{deadline}</Chip>}
            </div>
            <Link to={jobPath(job)} className="mt-4 flex h-12 items-center justify-center rounded-control bg-ember px-5 font-bold text-on-ember hover:brightness-95 focus-ring">
                {i18n.t('Xem chi tiết & ứng tuyển')}
            </Link>

            <h3 className="mb-2 mt-6 text-lg">{i18n.t('Mô tả công việc')}</h3>
            <RichText text={job.description || i18n.t('Nhà tuyển dụng chưa cập nhật mô tả công việc.')} className="reading text-muted" />
            {SECTIONS.map(({ field, title }) => {
                const items = listItems(job[field]);
                return (
                    items.length > 0 && (
                        <section key={field}>
                            <h3 className="mb-2 mt-6 text-lg">{title}</h3>
                            <ul className="reading list-disc pl-5 text-muted">
                                {items.map((item, index) => (
                                    <li key={index}>
                                        <InlineText parts={item} />
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )
                );
            })}
        </article>
    );
};

export default JobPreview;
