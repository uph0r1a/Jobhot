import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutDashboard, MessageSquare, ClipboardList, Users, Building2, CreditCard } from 'lucide-react';
import DashboardShell, { type DashboardTab } from '../components/dashboard/DashboardShell';
import OverviewTab from '../components/employer/OverviewTab';
import JobsTab from '../components/employer/JobsTab';
import CandidatesTab from '../components/employer/CandidatesTab';
import Button from '../components/ui/Button';
import { TextField, SelectField, TextArea } from '../components/ui/Field';
import { Notice } from '../components/ui/States';
import Skeleton from '../components/ui/Skeleton';
import { useToast } from '../providers/AppProviders';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { rest } from '../lib/api';
import { patchSession, signOut, useSession } from '../lib/auth';
import { cleanQuery, nfc } from '../lib/format';
import type { EmployerSummary } from '../types/rest';
import type { CompanyProfileDto } from '../types/rest';

type TabId = 'overview' | 'jobs' | 'candidates' | 'company' | 'billing';

interface CompanyForm {
    name: string;
    email: string;
    phone: string;
    address: string;
    website: string;
    size: string;
    industry: string;
    description: string;
}

type FormControlEvent = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;

const CATEGORIES = ['Công nghệ thông tin', 'Marketing / PR', 'Thiết kế', 'Kế toán / Kiểm toán', 'Kinh doanh / Bán hàng', 'Nhân sự', 'Dịch vụ khách hàng'];
const COMPANY_SIZES = ['1-10 nhân viên', '10-50 nhân viên', '50-100 nhân viên', '100-500 nhân viên', 'Trên 500 nhân viên'];

const TABS: DashboardTab<TabId | 'messages'>[] = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'jobs', label: 'Quản lý tin đăng', shortLabel: 'Tin đăng', icon: ClipboardList },
    { id: 'candidates', label: 'Quản lý ứng viên', shortLabel: 'Ứng viên', icon: Users },
    { id: 'messages', label: 'Tin nhắn', icon: MessageSquare },
    { id: 'company', label: 'Thông tin công ty', shortLabel: 'Công ty', icon: Building2 },
];

if (import.meta.env.VITE_BILLING === 'true') TABS.push({ id: 'billing', label: 'Gói tuyển dụng', shortLabel: 'Gói', icon: CreditCard });

const CompanyTab = ({ onCompanyNameChange }: { onCompanyNameChange: (name: string) => void }) => {
    const toast = useToast();
    const [form, setForm] = useState<CompanyForm | null>(null);
    const [loadError, setLoadError] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        void rest<CompanyProfileDto>('/employer/company').then((result) => {
            if (cancelled) return;
            const u: Partial<CompanyProfileDto> = result.data ?? {};
            if (!result.ok) setLoadError(result.message || 'Không thể tải thông tin công ty.');
            setForm({ name: u.company ?? '', email: u.email ?? '', phone: u.phone ?? '', address: u.address ?? '', website: u.website ?? '', size: u.companySize ?? '', industry: u.industry ?? '', description: u.bio ?? '' });
        });
        return () => { cancelled = true; };
    }, []);

    const set = (key: keyof CompanyForm) => (event: FormControlEvent) => setForm((current) => (current ? { ...current, [key]: event.target.value } : current));

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!form) return;
        setError('');
        setSaving(true);
        const result = await rest('/employer/company', { method: 'PUT', body: { company: cleanQuery(form.name), email: form.email, phone: form.phone, address: form.address, website: form.website, companySize: form.size, industry: form.industry, bio: nfc(form.description) } });
        setSaving(false);

        if (!result.ok) return setError(result.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
        patchSession({ company: cleanQuery(form.name) });
        onCompanyNameChange(cleanQuery(form.name));
        toast('Đã lưu thông tin công ty');
    };

    if (!form) return <div className="max-w-3xl space-y-4" role="status" aria-label="Đang tải thông tin công ty"><Skeleton className="h-20" /><Skeleton className="h-72" /></div>;

    return (
        <div className="max-w-3xl">
            <div className="mb-6 flex items-center gap-4">
                <span className="flex size-16 items-center justify-center rounded-2xl bg-ink text-xl font-bold text-cream" aria-hidden="true">{(form.name || 'CT').trim().slice(0, 2).toUpperCase()}</span>
                <div><h2 className="font-sans text-2xl tracking-normal">{form.name || 'Công ty của bạn'}</h2><p className="text-sm text-muted">{form.industry || 'Chưa cập nhật ngành'} · {form.size || 'Chưa cập nhật quy mô'}</p></div>
            </div>

            {(loadError || error) && <Notice className="mb-5">{loadError || error}</Notice>}

            <form onSubmit={save} className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
                <div className="grid gap-5 sm:grid-cols-2">
                    <TextField label="Tên công ty" required value={form.name} onChange={set('name')} />
                    <TextField label="Website" value={form.website} onChange={set('website')} placeholder="https://" />
                    <TextField label="Email liên hệ" type="email" value={form.email} onChange={set('email')} />
                    <TextField label="Số điện thoại" value={form.phone} onChange={set('phone')} />
                    <SelectField label="Ngành nghề" value={form.industry} onChange={set('industry')}><option value="">Chọn ngành nghề</option>{[...new Set([form.industry, ...CATEGORIES])].filter(Boolean).map((item) => <option key={item}>{item}</option>)}</SelectField>
                    <SelectField label="Quy mô" value={form.size} onChange={set('size')}><option value="">Chọn quy mô</option>{[...new Set([form.size, ...COMPANY_SIZES])].filter(Boolean).map((item) => <option key={item}>{item}</option>)}</SelectField>
                </div>
                <TextField label="Địa chỉ" required value={form.address} onChange={set('address')} />
                <TextArea label="Mô tả công ty" required rows={5} value={form.description} onChange={set('description')} placeholder="Về công ty, văn hóa, sứ mệnh…" />
                <div><Button type="submit" size="lg" loading={saving}>{saving ? 'Đang lưu' : 'Lưu thay đổi'}</Button></div>
            </form>
        </div>
    );
};

const Employer = () => {
    useDocumentTitle('Nhà tuyển dụng');
    const navigate = useNavigate();
    const session = useSession();
    const [tab, setTab] = useState<TabId>('overview');
    const [company, setCompany] = useState(session.company || '');
    /** Bumped after every job / application change so lists and counters elsewhere on the screen refetch. */
    const [version, setVersion] = useState(0);
    const summary = useRest<EmployerSummary>('/employer/summary', { v: version });

    const changed = () => setVersion((value) => value + 1);
    const logout = () => { signOut(); void navigate('/login'); };

    const panels: Record<TabId, ReactElement> = {
        billing: <a href="/billing">Gói tuyển dụng</a>,
        overview: <OverviewTab summary={summary.data} summaryError={summary.error && !summary.data ? summary.error : ''} onRetrySummary={summary.reload} onJobs={() => setTab('jobs')} onCandidates={() => setTab('candidates')} version={version} />,
        jobs: <JobsTab onChanged={changed} version={version} />,
        candidates: <CandidatesTab onChanged={changed} version={version} />,
        company: <CompanyTab onCompanyNameChange={setCompany} />,
    };

    const chips = summary.data ? [`${summary.data.activeJobs} tin đang tuyển`, `${summary.data.totalApplicants} ứng viên`] : [];

    return (
        <DashboardShell portal="Nhà tuyển dụng" tabs={TABS} activeTab={tab} onTab={(id) => id === 'messages' ? void navigate('/messages') : id === 'billing' ? window.location.assign('/billing') : setTab(id)} userName={company || session.name || 'Công ty của bạn'} userSub={session.email || 'Nhà tuyển dụng'} avatar={session.avatar} onLogout={logout} chips={chips}>
            {panels[tab]}
        </DashboardShell>
    );
};

export default Employer;
