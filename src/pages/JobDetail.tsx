import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { ArrowLeft, Bookmark, Check, CheckCircle2, AlertCircle, AlertTriangle, ExternalLink, type LucideIcon } from 'lucide-react';
import Button from '../components/ui/Button';
import Dialog from '../components/ui/Dialog';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import Skeleton from '../components/ui/Skeleton';
import { ErrorState } from '../components/ui/States';
import { useLoginPrompt, useToast } from '../providers/AppProviders';
import useDocumentTitle from '../hooks/useDocumentTitle';
import useJsonLd from '../hooks/useJsonLd';
import ShareButton from '../components/jobs/ShareButton';
import { buildJobPostingLd } from '../lib/jobPosting';
import { rest } from '../lib/api';
import { homePathFor, useSession } from '../lib/auth';
import { cx, daysLeft, formatDate, isExpired, isPublicJob, toLines } from '../lib/format';
import type { Job, JobStatusFlags } from '../types/api';
import { fetchJob, setJobSaved } from '../lib/jobs';

type ResultType = 'success' | 'error' | 'warning';

const Tile = ({ label, value, tone = 'neutral' }: { label: string; value?: string | null; tone?: 'neutral' | 'warn' }) => (
    <div className={cx('rounded-2xl px-4 py-3.5', tone === 'warn' ? 'bg-warn-soft text-warn-ink' : 'bg-sunken text-ink')}>
        <p className={cx('text-xs', tone === 'warn' ? 'text-warn-ink' : 'text-muted')}>{label}</p>
        <p className="tnum mt-0.5 text-base font-bold">{value || 'Thoả thuận'}</p>
    </div>
);

const Bullets = ({ title, items }: { title: string; items: string[] }) =>
    items.length > 0 && (
        <section className="mt-9">
            <h2 className="mb-3 text-2xl">{title}</h2>
            <ul className="list-disc space-y-2 pl-6 marker:text-muted">
                {items.map((item, index) => <li key={index} className="reading pl-1 text-muted">{item}</li>)}
            </ul>
        </section>
    );

const Fact = ({ label, value }: { label: string; value?: string | null }) =>
    value ? (
        <div>
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="text-[15px] font-semibold">{value}</dd>
        </div>
    ) : null;

const DetailSkeleton = () => (
    <div className="mx-auto min-h-svh max-w-page px-page py-8" role="status" aria-label="Đang tải việc làm">
        <Skeleton className="mb-4 h-12 w-2/3" />
        <Skeleton className="mb-6 h-5 w-40" />
        <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-[72px] rounded-2xl" />)}</div>
        <Skeleton className="h-64 rounded-card" />
    </div>
);

const RESULT_ICON: Record<ResultType, LucideIcon> = { success: CheckCircle2, error: AlertCircle, warning: AlertTriangle };
const RESULT_TONE: Record<ResultType, string> = { success: 'bg-success-soft text-success', error: 'bg-danger-soft text-danger', warning: 'bg-warn-soft text-warn-ink' };
const RESULT_TITLE: Record<ResultType, string> = { success: 'Ứng tuyển thành công', error: 'Có lỗi xảy ra', warning: 'Bạn đã ứng tuyển rồi' };

const JobDetail = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const session = useSession();
    const requireLogin = useLoginPrompt();
    const toast = useToast();

    const [job, setJob] = useState<Job | null | undefined>(undefined);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const [applied, setApplied] = useState(false);
    const [applying, setApplying] = useState(false);
    const [result, setResult] = useState<{ type: ResultType; message: string } | null>(null);

    useDocumentTitle(job?.title);
    // UI-09: schema.org JobPosting for search engines; only for a job that can still be applied to, and never for the not-found state.
    const pageUrl = job ? `${window.location.origin}/jobs/${job.id}` : '';
    useJsonLd(job && !isExpired(job.deadline) && isPublicJob(job) ? buildJobPostingLd(job, pageUrl) : null);

    // NEW-60: only a seeker (or a visitor, who is asked to sign in) is offered Apply / Save. Employers and admins get a note instead; the API refuses them too (RequireRole).
    const otherRole = session.isLoggedIn && session.role !== 'user' ? session.role : null;

    const load = useCallback(async () => {
        setJob(undefined);
        setError('');
        const response = await fetchJob(id ?? '');

        if (!response.job) {
            setJob(null);
            setError(response.status === 404 ? 'Không tìm thấy công việc này. Có thể tin đã bị gỡ.' : response.message || 'Không tải được công việc.');
            return;
        }
        setJob(response.job);
    }, [id]);

    useEffect(() => { void load(); }, [load]);

    useEffect(() => {
        if (!session.isLoggedIn || otherRole) { setApplied(false); setSaved(false); return undefined; }
        let cancelled = false;
        void rest<JobStatusFlags>(`/me/jobs/${Number(id)}/state`).then((status) => {
            if (!cancelled && status.ok && status.data) { setApplied(status.data.applied); setSaved(status.data.saved); }
        });
        return () => { cancelled = true; };
    }, [id, session.isLoggedIn, otherRole]);

    const handleSave = async () => {
        if (otherRole) return;
        if (!requireLogin('để lưu việc làm')) return;
        const next = !saved;
        setSaved(next);
        const response = await setJobSaved(Number(id), next);
        if (!response.ok) { setSaved(!next); toast(response.message || 'Không thể cập nhật việc làm đã lưu.', 'error'); return; }
        toast(next ? 'Đã lưu việc làm' : 'Đã bỏ lưu việc làm');
    };

    const handleApply = async () => {
        if (otherRole) return;
        if (applied) return setResult({ type: 'warning', message: 'Bạn đã ứng tuyển công việc này rồi.' });
        if (!requireLogin('để ứng tuyển')) return;

        setApplying(true);
        const response = await rest(`/jobs/${Number(id)}/applications`, { method: 'POST' });
        setApplying(false);

        if (response.ok) {
            setApplied(true);
            setResult({ type: 'success', message: 'Nhà tuyển dụng sẽ xem hồ sơ và liên hệ với bạn sớm.' });
        } else {
            setResult({ type: 'error', message: response.message || 'Ứng tuyển thất bại. Vui lòng thử lại.' });
        }
    };

    const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/jobs'));

    if (job === undefined) return <DetailSkeleton />;
    if (job === null) {
        return (
            <div className="mx-auto max-w-page px-page py-16">
                <ErrorState message={error} onRetry={error.includes('Không tìm thấy') ? undefined : load} />
                <p className="text-center"><Button as={Link} to="/jobs" variant="outline">Xem việc làm khác</Button></p>
            </div>
        );
    }

    const left = daysLeft(job.deadline);
    const expired = isExpired(job.deadline);
    const deadlineText = job.deadline ? formatDate(job.deadline) : 'Không giới hạn';
    const remaining = !job.deadline ? 'Không giới hạn thời gian' : expired ? 'Đã hết hạn nộp' : `Còn ${left} ngày để ứng tuyển`;
    const ApplyIcon = applied ? Check : null;
    const related = Array.isArray(job.related_jobs) ? job.related_jobs : [];

    const applyButton = (extra = '') => (
        <Button size="lg" loading={applying} disabled={applied} onClick={handleApply} className={extra}>
            {ApplyIcon && <ApplyIcon className="size-4" aria-hidden="true" />}
            {applied ? 'Đã ứng tuyển' : 'Ứng tuyển ngay'}
        </Button>
    );

    const saveButton = (iconOnly: boolean) => (
        <Button variant="outline" size={iconOnly ? 'icon' : 'lg'} onClick={handleSave} aria-pressed={saved} aria-label={iconOnly ? (saved ? 'Bỏ lưu việc làm' : 'Lưu việc làm') : undefined} className="border-2">
            <Bookmark className={cx('size-5', saved && 'fill-ink')} aria-hidden="true" />
            {!iconOnly && (saved ? 'Đã lưu' : 'Lưu việc làm')}
        </Button>
    );

    return (
        <div className={cx('mx-auto max-w-page px-page pt-6 md:pt-8', otherRole ? 'pb-16' : 'pb-32 lg:pb-16')}>
            <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
                <article className="rounded-[28px] border border-line bg-surface p-5 sm:p-9">
                    <div className="mb-4 flex items-center justify-between gap-3">
                        <button type="button" onClick={goBack} className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-semibold text-ember-deep focus-ring hover:underline">
                            <ArrowLeft className="size-4" aria-hidden="true" />Quay lại kết quả
                        </button>
                        <ShareButton title={job.title} text={`${job.title} · ${job.company}`} url={pageUrl} />
                    </div>

                    <div className="flex items-start gap-4">
                        <CompanyAvatar name={job.company} logo={job.logo} size="lg" className="hidden sm:flex" />
                        <div>
                            <h1 className="text-[32px] sm:text-[40px]">{job.title}</h1>
                            <p className="mt-1 text-lg text-muted">{job.company}</p>
                        </div>
                    </div>

                    <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
                        <Tile label="Mức lương" value={job.salary} />
                        <Tile label="Địa điểm" value={job.location} />
                        <Tile label="Hình thức" value={job.work_type || 'Full-time'} />
                        <Tile tone="warn" label={!job.deadline ? 'Hạn nộp' : expired ? 'Hạn nộp · đã hết hạn' : `Hạn nộp · còn ${left} ngày`} value={deadlineText} />
                    </div>

                    <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-5 md:grid-cols-4">
                        <Fact label="Cấp bậc" value={job.level} />
                        <Fact label="Kinh nghiệm" value={job.experience} />
                        <Fact label="Số lượng" value={job.quantity ? `${job.quantity} người` : ''} />
                        <Fact label="Giới tính" value={job.gender} />
                    </dl>

                    <section className="mt-9">
                        <h2 className="mb-3 text-2xl">Mô tả công việc</h2>
                        <p className="reading whitespace-pre-line text-muted">{job.description || 'Nhà tuyển dụng chưa cập nhật mô tả công việc.'}</p>
                    </section>

                    <Bullets title="Trách nhiệm công việc" items={toLines(job.responsibilities)} />
                    <Bullets title="Yêu cầu" items={toLines(job.requirements)} />
                    <Bullets title="Quyền lợi" items={toLines(job.benefits)} />
                </article>

                <aside className="flex flex-col gap-4 lg:sticky lg:top-28">
                    {otherRole ? (
                        <div className="rounded-[28px] border border-line bg-surface p-6">
                            <p className={cx('mb-3 text-sm', expired ? 'font-semibold text-danger' : 'text-muted')}>{remaining}</p>
                            <p className="mb-4 font-semibold">{otherRole === 'employer' ? 'Bạn đang đăng nhập với tài khoản nhà tuyển dụng.' : 'Bạn đang đăng nhập với tài khoản quản trị.'}</p>
                            <p className="mb-4 text-sm text-muted">Chỉ tài khoản người tìm việc mới ứng tuyển hoặc lưu việc làm được.</p>
                            <Button as={Link} to={homePathFor(otherRole)} variant="outline" size="lg" className="w-full">
                                {otherRole === 'employer' ? 'Về trang nhà tuyển dụng' : 'Về trang quản trị'}
                            </Button>
                        </div>
                    ) : (
                        <div className="hidden rounded-[28px] border border-line bg-surface p-6 lg:block">
                            <p className={cx('mb-4 text-sm', expired ? 'font-semibold text-danger' : 'text-muted')}>{remaining}</p>
                            <div className="flex flex-col gap-3">
                                {applyButton()}
                                {saveButton(false)}
                            </div>
                        </div>
                    )}

                    <div className="rounded-[28px] border border-line bg-surface p-6">
                        <h2 className="font-sans text-base font-bold tracking-normal">Về công ty</h2>
                        <p className="mt-1 font-semibold">{job.company}</p>
                        <p className="reading mt-2 whitespace-pre-line text-sm text-muted">{job.company_description || 'Công ty chưa cập nhật giới thiệu.'}</p>
                        <dl className="mt-4 space-y-3 border-t border-line pt-4">
                            <Fact label="Quy mô" value={job.company_size} />
                            <Fact label="Lĩnh vực" value={job.company_field} />
                            <Fact label="Địa chỉ" value={job.company_address || job.location} />
                        </dl>
                        {job.company_website && /^https?:\/\//i.test(job.company_website) && (
                            <a href={job.company_website} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">
                                Website công ty <ExternalLink className="size-3.5" aria-hidden="true" />
                            </a>
                        )}
                    </div>

                    {related.length > 0 && (
                        <div className="rounded-[28px] border border-line bg-surface p-6">
                            <h2 className="font-sans text-base font-bold tracking-normal">Việc làm liên quan</h2>
                            <ul className="mt-3 divide-y divide-line">
                                {related.map((item) => (
                                    <li key={item.id}>
                                        <Link to={`/jobs/${item.id}`} className="block rounded-md py-3 focus-ring hover:underline">
                                            <span className="block text-[15px] font-semibold leading-snug">{item.title}</span>
                                            <span className="block text-[13px] text-muted">{item.company} · {item.location}</span>
                                            {item.salary && <span className="tnum mt-0.5 block text-[13px] font-semibold">{item.salary}</span>}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </aside>
            </div>

            {!otherRole && (
                <div className="glass fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-x-0 border-b-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:hidden">
                    {saveButton(true)}
                    {applyButton('flex-1')}
                </div>
            )}

            {result && (
                <Dialog size="sm" onClose={() => setResult(null)} title={RESULT_TITLE[result.type]} description={result.message}>
                    {(() => {
                        const Icon = RESULT_ICON[result.type];
                        return (
                            <div className="mt-2 flex flex-col gap-3">
                                <span className={cx('flex size-14 items-center justify-center rounded-2xl', RESULT_TONE[result.type])}><Icon className="size-7" aria-hidden="true" /></span>
                                {result.type === 'success' && <Button as={Link} to="/applications" size="lg">Xem đơn ứng tuyển</Button>}
                                <Button variant={result.type === 'success' ? 'outline' : 'primary'} size="lg" onClick={() => setResult(null)}>Đóng</Button>
                            </div>
                        );
                    })()}
                </Dialog>
            )}
        </div>
    );
};

export default JobDetail;
