import { useId, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Briefcase, Building2, Camera, Check, UserRound, type LucideIcon } from 'lucide-react';
import { AuthCard, AuthResult } from '../components/layout/AuthLayout';
import Button from '../components/ui/Button';
import { TextField, SelectField, Checkbox } from '../components/ui/Field';
import { PasswordField, PasswordStrength } from '../components/ui/PasswordField';
import { Notice } from '../components/ui/States';
import SocialSignIn from '../components/ui/SocialSignIn';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { cleanQuery, cx } from '../lib/format';
import { checkConfirm, checkEmail, checkFullName, checkNewPassword } from '../lib/validation';
import type { RegisterRole } from '../types/api';

interface BasicInfo {
    fullName: string;
    email: string;
    password: string;
    confirm: string;
    avatar: string;
}

type BasicField = Exclude<keyof BasicInfo, 'avatar'>;

interface RoleData {
    role: RegisterRole;
    industry: string;
    company: string;
    acceptTerms: boolean;
}

const INDUSTRIES = ['Công nghệ thông tin', 'Marketing / PR', 'Thiết kế', 'Kế toán / Kiểm toán', 'Kinh doanh / Bán hàng', 'Nhân sự', 'Dịch vụ khách hàng', 'Xây dựng', 'Giáo dục / Đào tạo', 'Y tế / Dược', 'Logistics / Vận tải', 'Khác'];
const STEPS = ['Thông tin', 'Loại tài khoản'];

const Stepper = ({ current }: { current: number }) => (
    <ol className="mb-7 flex items-center gap-3 text-sm" aria-label="Các bước đăng ký">
        {STEPS.map((label, index) => {
            const number = index + 1;
            const done = current > number;
            const active = current === number;

            return (
                <li key={label} aria-current={active ? 'step' : undefined} className="flex items-center gap-2.5">
                    <span className={cx('flex size-7 items-center justify-center rounded-full border-[1.5px] text-[13px] font-bold', done ? 'border-ink bg-ink text-cream' : active ? 'border-ink bg-ember text-on-ember' : 'border-line-strong text-muted')}>
                        {done ? <Check className="size-4" aria-hidden="true" /> : number}
                    </span>
                    <span className={cx(active ? 'font-bold text-ink' : 'text-muted')}>{label}</span>
                    {index < STEPS.length - 1 && <span aria-hidden="true" className="mx-1 h-px w-8 bg-line-strong" />}
                </li>
            );
        })}
    </ol>
);

const resizeAvatar = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = (event) => {
            const image = new Image();
            image.onerror = reject;
            image.onload = () => {
                const MAX = 256; // shown at 80 px at most; 256 covers a 3x phone screen and is a third of the bytes of 400
                const scale = Math.min(1, MAX / Math.max(image.width, image.height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(image.width * scale);
                canvas.height = Math.round(image.height * scale);
                const context = canvas.getContext('2d');
                if (!context) return reject(new Error('Canvas is not available'));
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.8));
            };
            const result = event.target?.result;
            if (typeof result !== 'string') return reject(new Error('Unreadable image'));
            image.src = result;
        };
        reader.readAsDataURL(file);
    });

const StepInfo = ({ initial, onNext }: { initial: BasicInfo; onNext: (info: BasicInfo) => void }) => {
    const [form, setForm] = useState(initial);
    const [errors, setErrors] = useState<Partial<Record<BasicField, string>>>({});
    const [avatarError, setAvatarError] = useState('');
    const avatarId = useId();

    const set = (key: BasicField) => (event: ChangeEvent<HTMLInputElement>) => { setForm((current) => ({ ...current, [key]: event.target.value })); setErrors((current) => ({ ...current, [key]: '' })); };

    const pickAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setAvatarError('');
        if (!file.type.startsWith('image/')) return setAvatarError('Vui lòng chọn tệp ảnh (JPG, PNG…).');
        if (file.size > 2 * 1024 * 1024) return setAvatarError('Ảnh tối đa 2 MB.');

        try {
            setForm((current) => ({ ...current, avatar: '' }));
            const resized = await resizeAvatar(file);
            setForm((current) => ({ ...current, avatar: resized }));
        } catch {
            setAvatarError('Không đọc được ảnh này. Hãy thử ảnh khác.');
        }
    };

    const check: Record<BasicField, () => string> = {
        fullName: () => checkFullName(form.fullName),
        email: () => checkEmail(form.email),
        password: () => checkNewPassword(form.password),
        confirm: () => checkConfirm(form.confirm, form.password),
    };

    // Inline validation: judged when the person leaves a filled field; the password change also re-judges a confirmation they already typed.
    const blur = (key: BasicField) => () => {
        if (!form[key]) return;
        setErrors((current) => ({ ...current, [key]: check[key](), ...(key === 'password' && form.confirm ? { confirm: checkConfirm(form.confirm, form.password) } : {}) }));
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const next: Partial<Record<BasicField, string>> = {};
        for (const key of Object.keys(check) as BasicField[]) next[key] = check[key]();
        setErrors(next);
        Object.values(next).every((message) => !message) && onNext({ ...form, fullName: cleanQuery(form.fullName), email: cleanQuery(form.email) });
    };

    return (
        <>
        <SocialSignIn verb="Đăng ký với" />
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
                <label htmlFor={avatarId} className="relative block cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
                    {form.avatar ? (
                        <img src={form.avatar} alt="Ảnh đại diện đã chọn" className="size-20 rounded-full border border-line object-cover" />
                    ) : (
                        <span className="flex size-20 items-center justify-center rounded-full border-[1.5px] border-dashed border-line-strong bg-sunken text-muted"><UserRound className="size-8" aria-hidden="true" /></span>
                    )}
                    <span className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full bg-ember text-on-ember"><Camera className="size-4" aria-hidden="true" /></span>
                    <input id={avatarId} type="file" accept="image/*" aria-label="Chọn ảnh đại diện" className="sr-only" onChange={pickAvatar} />
                </label>
                <div>
                    <p className="text-sm font-semibold">Ảnh đại diện <span className="font-normal text-muted">(tuỳ chọn)</span></p>
                    <p className={cx('text-[13px]', avatarError ? 'font-medium text-danger' : 'text-muted')} role={avatarError ? 'alert' : undefined}>{avatarError || 'Tối đa 2 MB'}</p>
                </div>
            </div>

            <TextField label="Họ và tên" name="name" required value={form.fullName} onChange={set('fullName')} onBlur={blur('fullName')} error={errors.fullName} autoComplete="name" placeholder="Nguyễn Văn A" />
            <TextField label="Email" name="username" type="email" required value={form.email} onChange={set('email')} onBlur={blur('email')} error={errors.email} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="example@email.com" />
            <PasswordField label="Mật khẩu" name="new-password" required value={form.password} onChange={set('password')} onBlur={blur('password')} error={errors.password} autoComplete="new-password" placeholder="Tối thiểu 8 ký tự" />
            <PasswordStrength password={form.password} />
            <PasswordField label="Xác nhận mật khẩu" name="confirm-password" required value={form.confirm} onChange={set('confirm')} onBlur={blur('confirm')} error={errors.confirm} autoComplete="new-password" placeholder="Nhập lại mật khẩu" hint={form.confirm && form.confirm === form.password ? 'Mật khẩu khớp.' : undefined} />

            <Button type="submit" size="lg">Tiếp theo <ArrowRight className="size-4" aria-hidden="true" /></Button>
        </form>
        </>
    );
};

const ROLES: Array<{ value: RegisterRole; icon: LucideIcon; title: string; desc: string }> = [
    { value: 'job_seeker', icon: Briefcase, title: 'Người tìm việc', desc: 'Tìm kiếm cơ hội nghề nghiệp' },
    { value: 'employer', icon: Building2, title: 'Nhà tuyển dụng', desc: 'Đăng tin và tìm ứng viên' },
];

const StepRole = ({ onBack, onSubmit, loading, serverError }: { onBack: () => void; onSubmit: (data: RoleData) => void; loading: boolean; serverError: string }) => {
    const [role, setRole] = useState<RegisterRole | ''>('');
    const [industry, setIndustry] = useState('');
    const [company, setCompany] = useState('');
    const [error, setError] = useState('');
    // SEC-20: never pre-ticked; the server refuses an account without it (auth.consent_required).
    const [accepted, setAccepted] = useState(false);
    const [consentError, setConsentError] = useState('');

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!role) return setError('Vui lòng chọn loại tài khoản.');
        if (!accepted) return setConsentError('Vui lòng đồng ý để tạo tài khoản.');
        onSubmit({ role, industry, company: cleanQuery(company), acceptTerms: true });
    };

    return (
        <form onSubmit={submit} className="flex flex-col gap-5">
            {serverError && <Notice>{serverError}</Notice>}

            <fieldset>
                <legend className="mb-3 text-sm font-semibold">Bạn đang tìm kiếm gì trên JobHot?</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                    {ROLES.map(({ value, icon: Icon, title, desc }) => (
                        <label key={value} className={cx('relative flex cursor-pointer flex-col gap-3 rounded-card border-2 p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus', role === value ? 'border-ink bg-sunken' : 'border-line hover:border-line-strong')}>
                            <input type="radio" name="role" value={value} checked={role === value} onChange={() => { setRole(value); setError(''); }} className="sr-only" />
                            <span className="flex size-11 items-center justify-center rounded-xl bg-ink text-cream"><Icon className="size-5" aria-hidden="true" /></span>
                            <span>
                                <span className="block text-[15px] font-bold">{title}</span>
                                <span className="block text-[13px] text-muted">{desc}</span>
                            </span>
                            {role === value && <span className="absolute right-3 top-3 flex size-6 items-center justify-center rounded-full bg-ink text-cream"><Check className="size-4" aria-hidden="true" /></span>}
                        </label>
                    ))}
                </div>
                {error && <p role="alert" className="mt-2 text-[13px] font-medium text-danger">{error}</p>}
            </fieldset>

            {role === 'job_seeker' && (
                <SelectField label="Ngành nghề quan tâm" optional hint="Để nhận gợi ý việc làm phù hợp." value={industry} onChange={(event) => setIndustry(event.target.value)}>
                    <option value="">Chọn ngành nghề</option>
                    {INDUSTRIES.map((item) => <option key={item} value={item}>{item}</option>)}
                </SelectField>
            )}

            {role === 'employer' && (
                <TextField label="Tên công ty" optional hint="Bạn có thể cập nhật sau trong hồ sơ công ty." value={company} onChange={(event) => setCompany(event.target.value)} placeholder="Ví dụ: FPT Software" />
            )}

            <div>
                <Checkbox
                    checked={accepted}
                    onChange={(event) => { setAccepted(event.target.checked); setConsentError(''); }}
                    aria-describedby={consentError ? 'consent-error' : undefined}
                    label={<>Tôi đã đọc và đồng ý với <Link to="/terms" target="_blank" className="font-bold text-ember-deep underline">Điều khoản sử dụng</Link> và <Link to="/privacy" target="_blank" className="font-bold text-ember-deep underline">Chính sách quyền riêng tư</Link>.</>}
                />
                {consentError && <p id="consent-error" role="alert" className="mt-1 text-[13px] font-medium text-danger">{consentError}</p>}
            </div>

            <div className="flex gap-3 pt-1">
                <Button variant="outline" size="lg" className="flex-1" onClick={onBack}><ArrowLeft className="size-4" aria-hidden="true" />Quay lại</Button>
                <Button type="submit" size="lg" className="flex-[1.4]" loading={loading}>{loading ? 'Đang tạo tài khoản' : 'Hoàn tất đăng ký'}</Button>
            </div>
        </form>
    );
};

const Register = () => {
    useDocumentTitle('Đăng ký');
    const navigate = useNavigate();
    const [step, setStep] = useState(1);
    const [basic, setBasic] = useState<BasicInfo>({ fullName: '', email: '', password: '', confirm: '', avatar: '' });
    const [loading, setLoading] = useState(false);
    const [serverError, setServerError] = useState('');

    const goTo = (next: number) => { setStep(next); window.scrollTo(0, 0); };

    const finish = async (roleData: RoleData) => {
        setLoading(true);
        setServerError('');
        const result = await rest('/auth/register', { method: 'POST', auth: false, body: { fullName: basic.fullName, email: basic.email, password: basic.password, role: roleData.role, industry: roleData.industry, company: roleData.company, avatar: basic.avatar, acceptTerms: roleData.acceptTerms } });
        setLoading(false);
        result.ok ? goTo(3) : setServerError(result.message || 'Đăng ký thất bại. Vui lòng thử lại.');
    };

    if (step === 3) {
        return (
            <AuthResult tone="success" title="Đăng ký thành công" actions={<Button size="lg" block onClick={() => navigate('/login')}>Đăng nhập ngay</Button>}>
                Chào mừng {basic.fullName} đến với JobHot. Đăng nhập bằng email <span className="font-bold text-ink">{basic.email}</span> để bắt đầu.
            </AuthResult>
        );
    }

    return (
        <AuthCard
            title={step === 1 ? 'Tạo tài khoản' : 'Bạn là ai?'}
            subtitle={step === 1 ? 'Miễn phí, chỉ mất một phút.' : 'Giúp chúng tôi gợi ý đúng cho bạn.'}
            wide
            footer={<>Đã có tài khoản? <Link to="/login" className="rounded-sm font-bold text-ember-deep underline-offset-4 hover:underline focus-ring">Đăng nhập</Link></>}
        >
            <Stepper current={step} />
            {step === 1 && <StepInfo initial={basic} onNext={(info) => { setBasic(info); goTo(2); }} />}
            {step === 2 && <StepRole onBack={() => goTo(1)} onSubmit={finish} loading={loading} serverError={serverError} />}
        </AuthCard>
    );
};

export default Register;
