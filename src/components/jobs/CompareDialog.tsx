import i18n from '../../i18n';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import Dialog from '../ui/Dialog';
import Skeleton from '../ui/Skeleton';
import { deadlineLabel, formatDate, isPastDeadline, isPublicJob } from '../../lib/format';
import { fetchJob } from '../../lib/jobs';
import { jobPath } from '../../lib/jobUrl';
import type { Job } from '../../types/api';

/** What the saved list already knows about a picked job: enough to name it when the posting itself is gone. */
export interface ComparedJob {
    id: number;
    title: string;
    company: string;
}

type Read = { state: 'ok'; job: Job } | { state: 'gone' } | { state: 'failed' };

const notStated = () => <span className="font-normal text-muted">{i18n.t('Tin không ghi')}</span>;

const FACTS: { label: string; value: (job: Job) => ReactNode }[] = [
    {
        get label() {
            return i18n.t('Mức lương');
        },
        value: (job) => job.salary || notStated(),
    },
    {
        get label() {
            return i18n.t('Hình thức làm việc');
        },
        value: (job) => job.work_type || notStated(),
    },
    {
        get label() {
            return i18n.t('Địa điểm');
        },
        value: (job) => job.location || notStated(),
    },
    {
        get label() {
            return i18n.t('Hạn nộp hồ sơ');
        },
        value: (job) =>
            job.deadline ? (
                <span className="flex flex-col items-start gap-1">
                    {formatDate(job.deadline)}
                    <Chip tone={isPastDeadline(job) ? 'neutral' : 'warn'}>{deadlineLabel(job)}</Chip>
                </span>
            ) : (
                notStated()
            ),
    },
];

const read = async (id: number): Promise<Read> => {
    const { job, status } = await fetchJob(id);
    if (status === 404 || (job && !isPublicJob(job))) return { state: 'gone' };
    return job ? { state: 'ok', job } : { state: 'failed' };
};

/**
 * NEW-161: two or three saved jobs side by side. The picks live in the Saved page's state only, so no address can carry them. Every fact is read again from the
 * public job endpoint: a posting that was closed or removed since it was saved says so instead of showing what the saved list remembers.
 */
const CompareDialog = ({ picks, onClose }: { picks: ComparedJob[]; onClose: () => void }) => {
    const [attempt, setAttempt] = useState(0);
    // By job id, never by column: the picks can lose a job while the dialog is open (an unsave that was still in flight).
    const [reads, setReads] = useState<ReadonlyMap<number, Read> | null>(null);

    useEffect(() => {
        let cancelled = false;
        void Promise.all(picks.map(async (pick) => [pick.id, await read(pick.id)] as const)).then((next) => {
            if (!cancelled) setReads(new Map(next));
        });
        return () => {
            cancelled = true;
        };
    }, [picks, attempt]);

    const retry = () => {
        setReads(null);
        setAttempt((value) => value + 1);
    };

    return (
        <Dialog title={i18n.t('So sánh việc làm')} variant="sheet" size="xl" onClose={onClose}>
            {reads === null ? (
                <div role="status" aria-label={i18n.t('Đang tải việc làm')}>
                    <Skeleton className="h-64 rounded-card" />
                </div>
            ) : (
                <>
                    {/* Each fact's name has a row of its own, so three columns still fit a 360 px phone. */}
                    <table className="w-full table-fixed border-collapse text-left text-sm wrap-break-word">
                        <thead>
                            <tr>
                                {picks.map((pick) => {
                                    const result = reads.get(pick.id);
                                    const job = result?.state === 'ok' ? result.job : null;
                                    return (
                                        <th key={pick.id} scope="col" className="px-1.5 pb-3 align-top sm:px-3">
                                            {job ? (
                                                <Link to={jobPath(job)} className="block min-h-11 rounded-sm text-[15px] font-bold underline underline-offset-2 focus-ring lg:min-h-0">
                                                    {job.title}
                                                </Link>
                                            ) : (
                                                <span className="text-[15px] font-bold">{pick.title}</span>
                                            )}
                                            <span className="mt-1 block font-normal text-muted">{job?.company ?? pick.company}</span>
                                            {result?.state === 'gone' && <span className="mt-2 block font-bold text-danger">{i18n.t('Tin không còn công khai')}</span>}
                                            {result?.state === 'failed' && <span className="mt-2 block font-bold text-danger">{i18n.t('Không tải được tin này')}</span>}
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {FACTS.map((fact) => (
                                <Fragment key={fact.label}>
                                    <tr>
                                        <th scope="colgroup" colSpan={picks.length} className="border-t border-line px-1.5 pt-3 text-xs font-bold text-muted sm:px-3">
                                            {fact.label}
                                        </th>
                                    </tr>
                                    <tr>
                                        {picks.map((pick) => {
                                            const result = reads.get(pick.id);
                                            return (
                                                <td key={pick.id} className="px-1.5 pb-3 pt-1 align-top font-semibold sm:px-3">
                                                    {result?.state === 'ok' ? fact.value(result.job) : <span className="font-normal text-muted">—</span>}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                </Fragment>
                            ))}
                        </tbody>
                    </table>
                    {picks.some((pick) => reads.get(pick.id)?.state === 'failed') && (
                        <Button variant="secondary" className="mt-4" onClick={retry}>
                            {i18n.t('Thử lại')}
                        </Button>
                    )}
                </>
            )}
        </Dialog>
    );
};

export default CompareDialog;
