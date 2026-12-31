import i18n from '../i18n';
import { useTranslation } from 'react-i18next';
import ApplyDialog from '../components/jobs/ApplyDialog';
import VerifiedBadge from '../components/jobs/VerifiedBadge';
import { workModeLabel } from '../lib/workModes';
import { useEffect, useState, type ReactNode, useRef } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { ArrowLeft, Bookmark, Check, CheckCircle2, AlertCircle, AlertTriangle, ExternalLink, Printer, type LucideIcon } from 'lucide-react';
import Button from '../components/ui/Button';
import Dialog from '../components/ui/Dialog';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import Skeleton from '../components/ui/Skeleton';
import { ErrorState } from '../components/ui/States';
import ReportJob from '../components/jobs/ReportJob';
import { useLoginPrompt } from '../providers/AppProviders';
import { useToast } from '../components/ui/Toast';
import useDocumentTitle from '../hooks/useDocumentTitle';
import useDocumentMeta from '../hooks/useDocumentMeta';
import useJsonLd from '../hooks/useJsonLd';
import ShareButton from '../components/jobs/ShareButton';
import RichText, { InlineText } from '../components/ui/RichText';
import { listItems, type Inline } from '../lib/richText';
import { buildJobPostingLd } from '../lib/jobPosting';
import { rest } from '../lib/api';
import { homePathFor, useSession } from '../lib/auth';
import { cx, formatDate, jobDaysLeft, isPastDeadline, isPublicJob } from '../lib/format';
import type { Job } from '../types/api';
import { fetchJob, setJobSaved } from '../lib/jobs';
import * as schemas from '../lib/apiSchemas';
import { jobIdFromSlug, jobPath } from '../lib/jobUrl';
import { rememberJob } from '../lib/recentJobs';

type ResultType = 'success' | 'error' | 'warning';

const t = (key: string, values?: Record<string, unknown>) => i18n.t(key, values ?? {});

const Tile = ({ label, value, tone = 'neutral' }: { label: ReactNode; value?: string | null; tone?: 'neutral' | 'warn' }) => (
    <div className={cx('rounded-2xl px-4 py-3.5', tone === 'warn' ? 'bg-warn-soft text-warn-ink' : 'bg-sunken text-ink')}>
        <p className={cx('text-xs', tone === 'warn' ? 'text-warn-ink' : 'text-muted')}>{label}</p>
        <p className="tnum mt-0.5 text-base font-bold">{value || t('Thoả thuận')}</p>
    </div>
);

const Bullets = ({ title, items }: { title: string; items: Inline[][] }) =>
    items.length > 0 && (
        <section className="mt-9">
            <h2 className="mb-3 text-2xl">{title}</h2>
            <ul className="list-disc space-y-2 pl-6 marker:text-muted">
                {items.map((item, index) => <li key={index} className="reading pl-1 text-muted"><InlineText parts={item} /></li>)}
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
    <div className="mx-auto min-h-svh max-w-page px-page py-8" role="status" aria-label={t('Đang tải việc làm')}>
        <Skeleton className="mb-4 h-12 w-2/3" />
        <Skeleton className="mb-6 h-5 w-40" />
        <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-[72px] rounded-2xl" />)}</div>
        <Skeleton className="h-64 rounded-card" />
    </div>
);

const RESULT_ICON: Record<ResultType, LucideIcon> = { success: CheckCircle2, error: AlertCircle, warning: AlertTriangle };
const RESULT_TONE: Record<ResultType, string> = { success: 'bg-success-soft text-success', error: 'bg-danger-soft text-danger', warning: 'bg-warn-soft text-warn-ink' };
const RESULT_TITLE: Record<ResultType, string> = { get success() {
        return i18n.t('Ứng tuyển thành công');
    }, get error() {
        return i18n.t('Có lỗi xảy ra');
    }, get warning() {
        return i18n.t('Bạn đã ứng tuyển rồi');
    } };

const JobDetail = () => {
    useTranslation();
    const params = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    // /jobs/:id (old links) or /viec-lam/:slug. '0' is no job: an address without a number gets the not-found page, never the job list.
    const id = params.id ?? jobIdFromSlug(params.slug ?? '') ?? '0';
    const session = useSession();
    const requireLogin = useLoginPrompt();
    const toast = useToast();

    // NEW-39: an answer counts only for the request it belongs to (this id, this attempt).
    const [attempt, setAttempt] = useState(0);
    const [answer, setAnswer] = useState<{ request: string; job?: Job | undefined; status: number; message?: string | undefined } | null>(null);
    const request = `${id}#${attempt}`;
    const settled = answer?.request === request ? answer : null;
    const job: Job | null | undefined = settled ? (settled.job ?? null) : undefined;
    const [saved, setSaved] = useState(false);
    // BUG-07: the job on screen, and the job whose heart was clicked before its state arrived.
    const shownId = useRef(id);
    const clickedId = useRef<string | undefined>(undefined);
    const saving = useRef(false);
    const [applied, setApplied] = useState(false);
    const [applying, setApplying] = useState(false);
    const [result, setResult] = useState<{ type: ResultType; message: string } | null>(null);

    useDocumentTitle(job?.title);
    // UI-09: schema.org JobPosting for search engines; only for a job that can still be applied to, and never for the not-found state.
    const pageUrl = job ? `${window.location.origin}${jobPath(job)}` : '';
    useDocumentMeta(
        job
            ? {
                  title: job.title,
                  description: [job.title, job.company, job.location, job.salary].filter(Boolean).join(' · ').slice(0, 160),
                  path: jobPath(job),
                  noindex: isPastDeadline(job) || !isPublicJob(job),
              }
            : { noindex: job === null },
    );
    useJsonLd(job && !isPastDeadline(job) && isPublicJob(job) ? buildJobPostingLd(job, pageUrl) : null);

    // NEW-60: only a seeker (or a visitor, who is asked to sign in) is offered Apply / Save. Employers and admins get a note instead; the API refuses them too (RequireRole).
    const otherRole = session.isLoggedIn && session.role !== 'user' ? session.role : null;

    useEffect(() => {
        const controller = new AbortController();
        void fetchJob(id, controller.signal).then((response) => {
            if (!controller.signal.aborted) setAnswer({ request, ...response });
        });
        return () => controller.abort();
    }, [id, request]);

    // FEAT-15: "recently viewed", kept in this browser
    useEffect(() => {
        if (job && job.id === Number(id)) rememberJob(job);
    }, [job, id]);

    // NEW-114d: move to the canonical address. A first visit is remembered in the state, because replacing the entry gives it a key and "back" would leave the site.
    useEffect(() => {
        if (!job || job.id !== Number(id) || location.pathname === jobPath(job)) return;
        const state = location.key === 'default' ? { direct: true } : (location.state as unknown);
        void navigate({ pathname: jobPath(job), search: location.search, hash: location.hash }, { replace: true, state });
    }, [job, id, location, navigate]);

    // FEAT-17: paper is white, so a page shown dark is printed light (Ctrl+P too, not only the button).
    useEffect(() => {
        const root = document.documentElement;
        let before: string | undefined;
        const light = () => {
            before = root.dataset['theme'];
            root.dataset['theme'] = 'light';
        };
        const restore = () => {
            if (before === undefined) delete root.dataset['theme'];
            else root.dataset['theme'] = before;
        };
        window.addEventListener('beforeprint', light);
        window.addEventListener('afterprint', restore);
        return () => {
            window.removeEventListener('beforeprint', light);
            window.removeEventListener('afterprint', restore);
        };
    }, []);

    useEffect(() => {
        if (!pageUrl) return undefined;
        const link = document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'canonical', href: pageUrl }));
        return () => link.remove();
    }, [pageUrl]);

    useEffect(() => {
        if (!session.isLoggedIn || otherRole) { setApplied(false); setSaved(false); return undefined; }
        let cancelled = false;
        shownId.current = id;
        clickedId.current = undefined;
        setApplied(false);
        setSaved(false);
        void rest(`/me/jobs/${Number(id)}/state`, { schema: schemas.jobState }).then((status) => {
            if (!cancelled && status.ok && status.data) { setApplied(status.data.applied); if (clickedId.current !== id) setSaved(status.data.saved); }
        });
        return () => { cancelled = true; };
    }, [id, session.isLoggedIn, otherRole]);

    const handleSave = async () => {
        if (otherRole) return;
        if (!requireLogin(t('để lưu việc làm'))) return;
        if (saving.current) return;
        saving.current = true;
        const next = !saved;
        clickedId.current = id;
        setSaved(next);
        const response = await setJobSaved(Number(id), next);
        saving.current = false;
        if (!response.ok) { if (shownId.current === id) setSaved(!next); toast(response.message || t('Không thể cập nhật việc làm đã lưu.'), 'error'); return; }
        toast(next ? t('Đã lưu việc làm') : t('Đã bỏ lưu việc làm'));
    };

    const handleApply = () => {
        if (otherRole) return;
        if (applied) return setResult({ type: 'warning', message: t('Bạn đã ứng tuyển công việc này rồi.') });
        if (!requireLogin(t('để ứng tuyển'))) return;

        setApplying(true);
    };

    const goBack = () => (location.key !== 'default' && !(location.state as { direct?: boolean } | null)?.direct ? navigate(-1) : navigate('/jobs'));

    if (job === undefined) return <DetailSkeleton />;
    if (job === null) {
        const missing = settled?.status === 404;
        return (
            <div className="mx-auto max-w-page px-page py-16">
                <ErrorState message={missing ? t('Không tìm thấy công việc này. Có thể tin đã bị gỡ.') : settled?.message || t('Không tải được công việc.')} onRetry={missing ? undefined : () => setAttempt((n) => n + 1)} />
                <p className="text-center"><Button as={Link} to="/jobs" variant="secondary">{t('Xem việc làm khác')}</Button></p>
            </div>
        );
    }

    const left = jobDaysLeft(job);
    const expired = isPastDeadline(job);
    const deadlineText = job.deadline ? formatDate(job.deadline) : t('Không giới hạn');
    const remaining = !job.deadline ? t('Không giới hạn thời gian') : expired ? t('Đã hết hạn nộp') : t('Còn {{v0}} ngày để ứng tuyển', { v0: left });
    const ApplyIcon = applied ? Check : null;
    const related = Array.isArray(job.related_jobs) ? job.related_jobs : [];

    const applyButton = (extra = '') => (
        <Button size="lg" disabled={applied} onClick={handleApply} className={extra}>
            {ApplyIcon && <ApplyIcon className="size-4" aria-hidden="true" />}
            {applied ? t('Đã ứng tuyển') : t('Ứng tuyển ngay')}
        </Button>
    );

    const saveButton = (iconOnly: boolean) => (
        <Button variant="secondary" size={iconOnly ? 'icon' : 'lg'} onClick={handleSave} aria-pressed={saved} aria-label={iconOnly ? (saved ? t('Bỏ lưu việc làm') : t('Lưu việc làm')) : undefined} className="border-2">
            <Bookmark className={cx('size-5', saved && 'fill-ink')} aria-hidden="true" />
            {!iconOnly && (saved ? t('Đã lưu') : t('Lưu việc làm'))}
        </Button>
    );

    return (
        <div data-print-job className={cx('mx-auto max-w-page px-page pt-6 md:pt-8 print:p-0', otherRole ? 'pb-16' : 'pb-32 lg:pb-16')}>
            <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px] print:block">
                <article className="rounded-[28px] border border-line bg-surface p-5 sm:p-9 print:border-0 print:p-0">
                    <div data-no-print className="mb-4 flex items-center justify-between gap-3">
                        <button type="button" onClick={goBack} className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-semibold text-ember-deep focus-ring hover:underline">
                            <ArrowLeft className="size-4" aria-hidden="true" />{t('Quay lại kết quả')}
                        </button>
                        <div className="flex items-center gap-1">
                            <Button variant="ghost" size="md" onClick={() => window.print()} aria-label={t('In tin tuyển dụng')}>
                                <Printer className="size-4" aria-hidden="true" />
                                <span className="hidden sm:inline">In tin</span>
                            </Button>
                            <ShareButton title={job.title} text={`${job.title} · ${job.company}`} url={pageUrl} />
                        </div>
                    </div>

                    <div className="flex items-start gap-4">
                        <CompanyAvatar name={job.company} logo={job.logo} size="lg" className="hidden sm:flex" />
                        <div>
                            <h1 className="text-[32px] sm:text-[40px]">{job.title}</h1>
                            <p className="mt-1 text-lg text-muted">{job.company}</p>
                            {job.company_verified && (
                                <div className="mt-2">
                                    <VerifiedBadge />
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
                        <Tile label={t('Mức lương')} value={job.salary} />
                        <Tile label={t('Địa điểm')} value={job.location} />
                        <Tile label={t('Hình thức')} value={job.work_type || 'Full-time'} />
                        {/* The countdown is left off paper, where it would be wrong the next day (FEAT-17). */}
                        <Tile tone="warn" label={<>{t('Hạn nộp')}{job.deadline && <span className="print:hidden">{expired ? t(' · đã hết hạn') : t(' · còn {{v0}} ngày', { v0: left })}</span>}</>} value={deadlineText} />
                    </div>

                    <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-5 md:grid-cols-4">
                        <Fact label={t('Cấp bậc')} value={job.level} />
                        <Fact label={t('Nơi làm việc')} value={workModeLabel(job.work_mode)} />
                        <Fact label={t('Kinh nghiệm')} value={job.experience} />
                        <Fact label={t('Số lượng')} value={job.quantity ? t('{{v0}} người', { v0: job.quantity }) : ''} />
                        <Fact label={t('Giới tính')} value={job.gender} />
                    </dl>

                    <section className="mt-9">
                        <h2 className="mb-3 text-2xl">{t('Mô tả công việc')}</h2>
                        <RichText text={job.description || t('Nhà tuyển dụng chưa cập nhật mô tả công việc.')} className="reading text-muted" />
                    </section>

                    <Bullets title={t('Trách nhiệm công việc')} items={listItems(job.responsibilities)} />
                    <Bullets title={t('Yêu cầu')} items={listItems(job.requirements)} />
                    <Bullets title={t('Quyền lợi')} items={listItems(job.benefits)} />
                    <p className="mt-8 hidden break-all border-t border-line pt-4 text-sm print:block">{t('Xem và ứng tuyển tại:')}{' '}{pageUrl}</p>
                    {!otherRole && <div className="mt-8"><ReportJob jobId={job.id} /></div>}
                </article>

                <aside className="flex flex-col gap-4 lg:sticky lg:top-28 print:static print:mt-6">
                    {otherRole ? (
                        <div data-no-print className="rounded-[28px] border border-line bg-surface p-6">
                            <p className={cx('mb-3 text-sm', expired ? 'font-semibold text-danger' : 'text-muted')}>{remaining}</p>
                            <p className="mb-4 font-semibold">{otherRole === 'employer' ? t('Bạn đang đăng nhập với tài khoản nhà tuyển dụng.') : t('Bạn đang đăng nhập với tài khoản quản trị.')}</p>
                            <p className="mb-4 text-sm text-muted">{t('Chỉ tài khoản người tìm việc mới ứng tuyển hoặc lưu việc làm được.')}</p>
                            <Button as={Link} to={homePathFor(otherRole)} variant="secondary" size="lg" className="w-full">
                                {otherRole === 'employer' ? t('Về trang nhà tuyển dụng') : t('Về trang quản trị')}
                            </Button>
                        </div>
                    ) : (
                        <div data-no-print className="hidden rounded-[28px] border border-line bg-surface p-6 lg:block">
                            <p className={cx('mb-4 text-sm', expired ? 'font-semibold text-danger' : 'text-muted')}>{remaining}</p>
                            <div className="flex flex-col gap-3">
                                {applyButton()}
                                {saveButton(false)}
                            </div>
                        </div>
                    )}

                    <div className="rounded-[28px] border border-line bg-surface p-6">
                        <h2 className="font-sans text-base font-bold tracking-normal">{t('Về công ty')}</h2>
                        <p className="mt-1 font-semibold">{job.company}</p>
                        <p className="reading mt-2 whitespace-pre-line text-sm text-muted">{job.company_description || t('Công ty chưa cập nhật giới thiệu.')}</p>
                        <dl className="mt-4 space-y-3 border-t border-line pt-4">
                            <Fact label={t('Quy mô')} value={job.company_size} />
                            <Fact label={t('Lĩnh vực')} value={job.company_field} />
                            <Fact label={t('Địa chỉ')} value={job.company_address || job.location} />
                        </dl>
                        {job.company_website && /^https?:\/\//i.test(job.company_website) && (
                            <a href={job.company_website} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">
                                {t('Website công ty')}{' '}<ExternalLink className="size-3.5" aria-hidden="true" />
                            </a>
                        )}
                    </div>

                    {related.length > 0 && (
                        <div data-no-print className="rounded-[28px] border border-line bg-surface p-6">
                            <h2 className="font-sans text-base font-bold tracking-normal">{t('Việc làm liên quan')}</h2>
                            <ul className="mt-3 divide-y divide-line">
                                {related.map((item) => (
                                    <li key={item.id}>
                                        <Link to={jobPath(item)} className="block rounded-md py-3 focus-ring hover:underline">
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
                <div className="glass fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-x-0 border-b-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:hidden" data-no-print>
                    {saveButton(true)}
                    {applyButton('flex-1')}
                </div>
            )}

            {applying && (
                <ApplyDialog
                    jobId={Number(id)}
                    title={job.title}
                    requiresCv={job.requires_cv === true}
                    onClose={() => setApplying(false)}
                    onApplied={(message) => {
                        setApplying(false);
                        setApplied(true);
                        setResult({ type: 'success', message });
                    }}
                />
            )}
            {result && (
                <Dialog size="sm" onClose={() => setResult(null)} title={t(RESULT_TITLE[result.type])} description={result.message}>
                    {(() => {
                        const Icon = RESULT_ICON[result.type];
                        return (
                            <div className="mt-2 flex flex-col gap-3">
                                <span className={cx('flex size-14 items-center justify-center rounded-2xl', RESULT_TONE[result.type])}><Icon className="size-7" aria-hidden="true" /></span>
                                {result.type === 'success' && <Button as={Link} to="/applications" size="lg">{t('Xem đơn ứng tuyển')}</Button>}
                                <Button variant={result.type === 'success' ? 'secondary' : 'primary'} size="lg" onClick={() => setResult(null)}>{t('Đóng')}</Button>
                            </div>
                        );
                    })()}
                </Dialog>
            )}
        </div>
    );
};

export default JobDetail;
