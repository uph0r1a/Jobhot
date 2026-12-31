import i18n from '../i18n';
import { jobPath } from '../lib/jobUrl';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, ArrowRight } from 'lucide-react';
import { statusOf } from '../components/applications/status';
import Button from '../components/ui/Button';
import { InterviewDisclosure } from '../components/applications/InterviewPanel';
import Chip from '../components/ui/Chip';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import { JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import ApplicationProgress from '../components/applications/ApplicationProgress';
import PushToggle from '../components/applications/PushToggle';
import Pagination from '../components/dashboard/Pagination';
import type { AppliedJob } from '../types/api';
import { formatDate } from '../lib/format';
import * as schemas from '../lib/apiSchemas';

const PAGE_SIZE = 20;

const Applications = () => {
    useDocumentTitle(i18n.t('Đơn ứng tuyển'));
    const [items, setItems] = useState<AppliedJob[] | null>(null);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);

    const load = useCallback(async () => {
        setError('');
        setItems(null);
        const result = await rest('/me/applications', { schema: schemas.paged(schemas.application), query: { page, pageSize: PAGE_SIZE } });
        if (result.ok) setTotal(result.data?.total ?? 0);
        if (result.ok) setItems((result.data?.items ?? []).map((a) => ({ id: a.id, job_id: a.jobId, status: a.status, closed: a.closed, applied_at: a.appliedAt ?? undefined, title: a.title, company: a.company, logo: a.logo, location: a.location, salary: a.salary ?? undefined, history: a.history, unread: a.unread, canMessage: a.canMessage })));
        else { setItems([]); setError(result.message || i18n.t('Không tải được danh sách đơn.')); }
        // FEAT-03: the changes are on screen now; the "Mới" marks stay for this visit.
        const unread = result.ok ? (result.data?.items ?? []).filter((a) => a.unread).map((a) => a.id) : [];
        if (unread.length) void rest('/me/applications/seen', { method: 'POST', body: { ids: unread } });
    }, [page]);

    useEffect(() => { void load(); }, [load]);

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="text-4xl md:text-5xl">{i18n.t('Đơn ứng tuyển')}</h1>
            {items && !error && <p className="tnum mt-2 text-muted">{total}{' '}{i18n.t('đơn')}</p>}
            <PushToggle />

            <div className="mt-6 max-w-4xl">
                {items === null ? <JobListSkeleton count={3} /> : error ? (
                    <ErrorState message={error} onRetry={load} className="rounded-card border border-line bg-surface" />
                ) : items.length === 0 ? (
                    <EmptyState icon={FileText} title={i18n.t('Chưa có đơn ứng tuyển')} action={<Button as={Link} to="/jobs">{i18n.t('Tìm việc làm')}</Button>} className="rounded-card border border-line bg-surface">
                        {i18n.t('Khi bạn ứng tuyển, trạng thái từng đơn sẽ hiện ở đây.')}
                    </EmptyState>
                ) : (
                    <ul className="flex flex-col gap-3">
                        {items.map((item) => {
                            const status = statusOf(item.status);
                            const Icon = status.icon;

                            return (
                                <li key={item.id} className="flex gap-3.5 rounded-card border border-line bg-surface p-4">
                                    <CompanyAvatar name={item.company} logo={item.logo} />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <h2 className="font-sans text-base font-bold leading-snug tracking-normal">{item.title}</h2>
                                            {item.unread && <Chip tone="sunken">{i18n.t('Mới')}</Chip>}
                                            <Chip tone={status.tone}><Icon className="size-3.5" aria-hidden="true" />{status.label}</Chip>
                                        </div>
                                        <p className="mt-0.5 text-sm text-muted">{item.company}{item.location && <> · {item.location}</>}</p>
                                        {item.salary && <p className="tnum mt-2 text-base font-bold">{item.salary}</p>}
                                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
                                            <span>{i18n.t('Ứng tuyển ngày')}{' '}{formatDate(item.applied_at)}</span>
                                            {item.closed && <Chip tone="sunken">{i18n.t('Tin đã đóng')}</Chip>}
                                            {item.canMessage && item.status !== 'withdrawn' && <Link className="inline-flex min-h-11 items-center rounded-md font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring" to={`/messages?application=${item.id}`}>{i18n.t('Nhắn tin')}</Link>}
                                            {!item.closed && <Link to={jobPath({ id: item.job_id, title: item.title })} className="inline-flex min-h-11 items-center gap-1 rounded-md font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">Xem tin <ArrowRight className="size-4" aria-hidden="true" /></Link>}
                                        </div>
                                        <ApplicationProgress application={item} onWithdrawn={() => void load()} />
                                        {item.status === 'interview' && <InterviewDisclosure applicationId={Number(item.id)} party="seeker" />}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {items && !error && <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />}
            </div>
        </div>
    );
};

export default Applications;
