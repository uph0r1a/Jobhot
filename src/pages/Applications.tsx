import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Clock3, Eye, CheckCircle2, XCircle, HelpCircle, ArrowRight, type LucideIcon } from 'lucide-react';
import Button from '../components/ui/Button';
import Chip from '../components/ui/Chip';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import { JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import Pagination from '../components/dashboard/Pagination';
import type { AppliedJob } from '../types/api';
import type { ChipTone } from '../components/ui/Chip';
import { formatDate } from '../lib/format';
import type { ApplicationDto, PagedDto } from '../types/rest';

const PAGE_SIZE = 20;

// Each status has a label AND an icon — colour is never the only signal.
const STATUS: Record<string, { label: string; tone: ChipTone; icon: LucideIcon }> = {
    new: { label: 'Đang chờ', tone: 'warn', icon: Clock3 },
    reviewing: { label: 'Đang xét', tone: 'info', icon: Eye },
    shortlisted: { label: 'Phù hợp', tone: 'success', icon: CheckCircle2 },
    interview: { label: 'Phỏng vấn', tone: 'info', icon: Eye },
    hired: { label: 'Đã tuyển', tone: 'success', icon: CheckCircle2 },
    rejected: { label: 'Từ chối', tone: 'danger', icon: XCircle },
    withdrawn: { label: 'Đã rút đơn', tone: 'neutral', icon: HelpCircle },
};
const UNKNOWN: { label: string; tone: ChipTone; icon: LucideIcon } = { label: 'Không rõ', tone: 'neutral', icon: HelpCircle };

const Applications = () => {
    useDocumentTitle('Đơn ứng tuyển');
    const [items, setItems] = useState<AppliedJob[] | null>(null);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);

    const load = useCallback(async () => {
        setError('');
        setItems(null);
        const result = await rest<PagedDto<ApplicationDto>>('/me/applications', { query: { page, pageSize: PAGE_SIZE } });
        if (result.ok) setTotal(result.data?.total ?? 0);
        if (result.ok) setItems((result.data?.items ?? []).map((a) => ({ id: a.id, job_id: a.jobId, status: a.status, applied_at: a.appliedAt ?? undefined, title: a.title, company: a.company, logo: a.logo, location: a.location, salary: a.salary ?? undefined })));
        else { setItems([]); setError(result.message || 'Không tải được danh sách đơn.'); }
    }, [page]);

    useEffect(() => { void load(); }, [load]);

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="text-4xl md:text-5xl">Đơn ứng tuyển</h1>
            {items && !error && <p className="tnum mt-2 text-muted">{total} đơn</p>}

            <div className="mt-6 max-w-4xl">
                {items === null ? <JobListSkeleton count={3} /> : error ? (
                    <ErrorState message={error} onRetry={load} className="rounded-card border border-line bg-surface" />
                ) : items.length === 0 ? (
                    <EmptyState icon={FileText} title="Chưa có đơn ứng tuyển" action={<Button as={Link} to="/jobs">Tìm việc làm</Button>} className="rounded-card border border-line bg-surface">
                        Khi bạn ứng tuyển, trạng thái từng đơn sẽ hiện ở đây.
                    </EmptyState>
                ) : (
                    <ul className="flex flex-col gap-3">
                        {items.map((item) => {
                            const status = STATUS[item.status] ?? UNKNOWN;
                            const Icon = status.icon;

                            return (
                                <li key={item.id} className="flex gap-3.5 rounded-card border border-line bg-surface p-4">
                                    <CompanyAvatar name={item.company} logo={item.logo} />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <h2 className="font-sans text-base font-bold leading-snug tracking-normal">{item.title}</h2>
                                            <Chip tone={status.tone}><Icon className="size-3.5" aria-hidden="true" />{status.label}</Chip>
                                        </div>
                                        <p className="mt-0.5 text-sm text-muted">{item.company}{item.location && <> · {item.location}</>}</p>
                                        {item.salary && <p className="tnum mt-2 text-base font-bold">{item.salary}</p>}
                                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
                                            <span>Ứng tuyển ngày {formatDate(item.applied_at)}</span>
                                            {item.status !== 'withdrawn' && <Link className="inline-flex min-h-11 items-center rounded-md font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring" to={`/messages?application=${item.id}`}>Nhắn tin</Link>}
                                            <Link to={`/jobs/${item.job_id}`} className="inline-flex min-h-11 items-center gap-1 rounded-md font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">Xem tin <ArrowRight className="size-4" aria-hidden="true" /></Link>
                                        </div>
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
