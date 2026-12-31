import { useIndustries } from '../hooks/useIndustries';
import SeekerSearch from '../components/employer/SeekerSearch';
import i18n from '../i18n';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import VerifiedBadge from '../components/jobs/VerifiedBadge';
import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LayoutDashboard, MessageSquare, ClipboardList, Users, Building2, CreditCard } from 'lucide-react';
import DashboardShell, { type DashboardTab } from '../components/dashboard/DashboardShell';
import OnboardingChecklist from '../components/employer/OnboardingChecklist';
import { isCompanyComplete } from '../lib/companyProfile';
import OverviewTab from '../components/employer/OverviewTab';
import JobsTab from '../components/employer/JobsTab';
import CandidatesTab from '../components/employer/CandidatesTab';
import BillingTab from '../components/employer/BillingTab';
import Button from '../components/ui/Button';
import { TextField, SelectField, TextArea } from '../components/ui/Field';
import { ErrorState, Notice } from '../components/ui/States';
import Skeleton from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import EmailVerificationNotice from '../components/account/EmailVerificationNotice';
import ConsentNotice from '../components/account/ConsentNotice';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { rest } from '../lib/api';
import { companySchema } from '../lib/formSchemas';
import { fieldErrors, type z } from '../lib/zod';
import { patchSession, signOut, useSession } from '../lib/auth';
import { cleanQuery, nfc } from '../lib/format';
import type { CompanyProfileDto } from '../types/rest';
import * as schemas from '../lib/apiSchemas';
import type { CompanyBody } from '../lib/api.generated';

type TabId = 'overview' | 'jobs' | 'candidates' | 'seekers' | 'company' | 'billing';

interface CompanyForm {
    name: string;
    email: string;
    phone: string;
    address: string;
    website: string;
    size: string;
    industry: string;
    description: string;
    taxCode: string;
}

type FormControlEvent = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;

const COMPANY_SIZES = ['1-10 nhân viên', '10-50 nhân viên', '50-100 nhân viên', '100-500 nhân viên', 'Trên 500 nhân viên'];

const TABS: DashboardTab<TabId | 'messages'>[] = [
    { id: 'overview', get label() {
        return i18n.t('Tổng quan');
    }, icon: LayoutDashboard },
    { id: 'jobs', get label() {
        return i18n.t('Quản lý tin đăng');
    }, get shortLabel() {
        return i18n.t('Tin đăng');
    }, icon: ClipboardList },
    { id: 'candidates', get label() {
        return i18n.t('Quản lý ứng viên');
    }, get shortLabel() {
        return i18n.t('Ứng viên');
    }, icon: Users },
    { id: 'seekers', get label() {
        return i18n.t('Tìm ứng viên');
    }, icon: Users },
    { id: 'messages', get label() {
        return i18n.t('Tin nhắn');
    }, icon: MessageSquare },
    { id: 'company', get label() {
        return i18n.t('Thông tin công ty');
    }, get shortLabel() {
        return i18n.t('Công ty');
    }, icon: Building2 },
];

if (import.meta.env.VITE_BILLING === 'true') TABS.push({ id: 'billing', get label() {
        return i18n.t('Gói tuyển dụng');
    }, get shortLabel() {
        return i18n.t('Gói');
    }, icon: CreditCard });

const CompanyTab = ({ onCompanyNameChange }: { onCompanyNameChange: (name: string) => void }) => {
    const industries = useIndustries();
    const toast = useToast();
    const [form, setForm] = useState<CompanyForm | null>(null);
    const [loadError, setLoadError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const [saving, setSaving] = useState(false);
    const [verified, setVerified] = useState(false);
    const [logo, setLogo] = useState<string | null>(null);
    const [logoBusy, setLogoBusy] = useState(false);
    const [error, setError] = useState('');
    const [fieldError, setFieldError] = useState<ReturnType<typeof fieldErrors<z.input<typeof companySchema>>>>({});

    useEffect(() => {
        let cancelled = false;
        void rest('/employer/company', { schema: schemas.companyProfile }).then((result) => {
            if (cancelled) return;
            // NEW-50: without the stored profile there is no form, because saving an empty one would overwrite it.
            if (!result.ok || !result.data) return setLoadError(result.message || i18n.t('Không thể tải thông tin công ty.'));
            const u: Partial<CompanyProfileDto> = result.data;
            setLoadError('');
            setForm({ name: u.company ?? '', email: u.email ?? '', phone: u.phone ?? '', address: u.address ?? '', website: u.website ?? '', size: u.companySize ?? '', industry: u.industry ?? '', description: u.bio ?? '', taxCode: u.taxCode ?? '' });
            setVerified(u.verified === true);
            setLogo(u.logo ?? null);
        });
        return () => { cancelled = true; };
    }, [attempt]);

    const set = (key: keyof CompanyForm) => (event: FormControlEvent) => setForm((current) => (current ? { ...current, [key]: event.target.value } : current));

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!form) return;
        setError('');
        const invalid = fieldErrors(companySchema, form);
        setFieldError(invalid);
        if (Object.keys(invalid).length > 0) return;
        setSaving(true);
        const result = await rest('/employer/company', { method: 'PUT', body: { company: cleanQuery(form.name), email: form.email, phone: form.phone, address: form.address, website: form.website, companySize: form.size, industry: form.industry, bio: nfc(form.description), taxCode: form.taxCode.trim() } satisfies CompanyBody });
        setSaving(false);

        if (!result.ok) return setError(result.message || i18n.t('Có lỗi xảy ra. Vui lòng thử lại.'));
        patchSession({ company: cleanQuery(form.name) });
        onCompanyNameChange(cleanQuery(form.name));
        // Saving a changed name, tax code, website or e-mail withdraws the badge on the server, so read it again.
        const saved = await rest('/employer/company', { schema: schemas.companyProfile });
        setVerified(saved.data?.verified === true);
        toast(i18n.t('Đã lưu thông tin công ty'));
    };

    const changeLogo = async (file: File | null) => {
        setError('');
        if (file && file.size > 2 * 1024 * 1024) return setError(i18n.t('Logo không được quá 2 MB.'));

        setLogoBusy(true);
        let body: FormData | undefined;
        if (file) {
            body = new FormData();
            body.append('file', file);
        }
        const result = await rest('/employer/company/logo', file ? { method: 'PUT', body, schema: schemas.companyProfile } : { method: 'DELETE' });
        setLogoBusy(false);

        if (!result.ok) return setError(result.message || i18n.t('Không thể cập nhật logo.'));
        setLogo(file ? ((result.data as { logo?: string | null }).logo ?? null) : null);
        toast(file ? i18n.t('Đã cập nhật logo') : i18n.t('Đã xóa logo'));
    };

    if (loadError) return <ErrorState message={loadError} onRetry={() => { setLoadError(''); setAttempt((n) => n + 1); }} />;
    if (!form) return <div className="max-w-3xl space-y-4" role="status" aria-label={i18n.t('Đang tải thông tin công ty')}><Skeleton className="h-20" /><Skeleton className="h-72" /></div>;

    return (
        <div className="max-w-3xl">
            <div className="mb-6 flex items-center gap-4">
                <CompanyAvatar key={logo} name={form.name || i18n.t('Công ty')} logo={logo} size="lg" />
                <div><h2 className="font-sans text-2xl tracking-normal">{form.name || i18n.t('Công ty của bạn')}</h2><p className="text-sm text-muted">{form.industry || i18n.t('Chưa cập nhật ngành')} · {form.size || i18n.t('Chưa cập nhật quy mô')}</p></div>
            </div>

            <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
                <label className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-line px-4 font-semibold focus-within:outline-2">
                    {logoBusy ? i18n.t('Đang tải…') : logo ? i18n.t('Đổi logo') : i18n.t('Tải logo lên')}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={logoBusy} onChange={(event) => {
                        void changeLogo(event.target.files?.[0] ?? null);
                        event.target.value = '';
                    }} />
                </label>
                {logo && <Button type="button" variant="secondary" size="sm" className="h-11" disabled={logoBusy} onClick={() => void changeLogo(null)}>{i18n.t('Xóa logo')}</Button>}
                <span className="text-muted">{i18n.t('PNG, JPEG, WebP hoặc GIF, tối đa 2 MB. Hiển thị công khai trên trang công ty và tin đăng.')}</span>
            </div>

            {error && <Notice className="mb-5">{error}</Notice>}

            <p className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted">
                {verified && <VerifiedBadge />}
                {verified ? i18n.t('Tin đăng hợp lệ của bạn hiển thị ngay. Đổi tên, mã số thuế, website hoặc email sẽ cần xác minh lại.') : i18n.t('Chưa xác minh: tin đăng cần quản trị viên duyệt. Mã số thuế và email theo tên miền công ty giúp việc xác minh nhanh hơn.')}
            </p>

            <form onSubmit={save} noValidate className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
                <div className="grid gap-5 sm:grid-cols-2">
                    <TextField label={i18n.t('Tên công ty')} required value={form.name} onChange={set('name')} error={fieldError.name} />
                    <TextField label="Website" value={form.website} onChange={set('website')} error={fieldError.website} placeholder="https://" />
                    <TextField label={i18n.t('Email liên hệ')} type="email" value={form.email} readOnly hint={i18n.t('Đổi email trong Cài đặt tài khoản.')} error={fieldError.email} />
                    <TextField label={i18n.t('Số điện thoại')} value={form.phone} onChange={set('phone')} error={fieldError.phone} />
                    <SelectField label={i18n.t('Ngành nghề')} value={form.industry} onChange={set('industry')}><option value="">{i18n.t('Chọn ngành nghề')}</option>{[...new Set([form.industry, ...industries])].filter(Boolean).map((item) => <option key={item} value={item}>{i18n.t(item)}</option>)}</SelectField>
                    <SelectField label={i18n.t('Quy mô')} value={form.size} onChange={set('size')}><option value="">{i18n.t('Chọn quy mô')}</option>{[...new Set([form.size, ...COMPANY_SIZES])].filter(Boolean).map((item) => <option key={item}>{item}</option>)}</SelectField>
                    <TextField label={i18n.t('Mã số thuế (không bắt buộc)')} value={form.taxCode} onChange={set('taxCode')} error={fieldError.taxCode} inputMode="numeric" maxLength={14} />
                </div>
                <TextField label={i18n.t('Địa chỉ')} required value={form.address} onChange={set('address')} error={fieldError.address} />
                <TextArea label={i18n.t('Mô tả công ty')} required rows={5} value={form.description} onChange={set('description')} error={fieldError.description} placeholder={i18n.t('Về công ty, văn hóa, sứ mệnh…')} />
                <div><Button type="submit" size="lg" loading={saving}>{saving ? i18n.t('Đang lưu') : i18n.t('Lưu thay đổi')}</Button></div>
            </form>
        </div>
    );
};

const Employer = () => {
    useDocumentTitle(i18n.t('Nhà tuyển dụng'));
    const navigate = useNavigate();
    const session = useSession();
    // Stripe sends the buyer back to /employer?billing=return|cancel (StripeGateway.cs).
    const [search] = useSearchParams();
    const returned = search.get('billing');
    const [tab, setTab] = useState<TabId>(import.meta.env.VITE_BILLING === 'true' && returned ? 'billing' : 'overview');
    const [company, setCompany] = useState(session.company || '');
    /** Bumped after every job / application change so lists and counters elsewhere on the screen refetch. */
    const [version, setVersion] = useState(0);
    const summary = useRest('/employer/summary', schemas.employerSummary, { v: version });

    const changed = () => setVersion((value) => value + 1);
    // FEAT-28: the onboarding steps. Until both answers are in, nothing is shown or blocked.
    const profile = useRest('/employer/company', schemas.companyProfile, { v: version });
    const posted = useRest('/employer/jobs', schemas.paged(schemas.employerJobSummary), { page: 1, pageSize: 1, v: version });
    const incomplete = !!profile.data && !isCompanyComplete(profile.data);
    const logout = () => { signOut(); void navigate('/login'); };

    const panels: Record<TabId, ReactElement> = {
        seekers: <SeekerSearch />,
        billing: <BillingTab returned={returned} />,
        overview: (
            <>
                {profile.data && posted.data && summary.data && (
                    <OnboardingChecklist
                        profileDone={!incomplete}
                        jobDone={posted.data.total > 0}
                        reviewDone={summary.data.totalApplicants > summary.data.newApplicants}
                        onCompany={() => setTab('company')}
                        onJobs={() => setTab('jobs')}
                        onCandidates={() => setTab('candidates')}
                    />
                )}
                <OverviewTab summary={summary.data} summaryError={summary.error && !summary.data ? summary.error : ''} onRetrySummary={summary.reload} onJobs={() => setTab('jobs')} onCandidates={() => setTab('candidates')} version={version} />
            </>
        ),
        jobs: <JobsTab onChanged={changed} version={version} onCompleteProfile={incomplete ? () => setTab('company') : undefined} />,
        candidates: <CandidatesTab onChanged={changed} version={version} />,
        company: <CompanyTab onCompanyNameChange={(name) => { setCompany(name); changed(); }} />,
    };

    const chips = summary.data ? [i18n.t('{{count}} tin đang tuyển', { count: summary.data.activeJobs }), i18n.t('{{total}} ứng viên', { total: summary.data.totalApplicants })] : [];

    return (
        <DashboardShell portal={i18n.t('Nhà tuyển dụng')} tabs={TABS} activeTab={tab} onTab={(id) => id === 'messages' ? void navigate('/messages') : setTab(id)} userName={company || session.name || i18n.t('Công ty của bạn')} userSub={session.email || i18n.t('Nhà tuyển dụng')} avatar={session.avatar} onLogout={logout} chips={chips}>
            <ConsentNotice />
            <EmailVerificationNotice />
            {panels[tab]}
        </DashboardShell>
    );
};

export default Employer;
