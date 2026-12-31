import { useIndustries } from '../hooks/useIndustries';
import i18n from '../i18n';
import { useTranslation } from 'react-i18next';
import { useId, useState, type ChangeEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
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
import { safeReturnPath } from '../lib/returnTo';
import { accountSchema, roleSchema } from '../lib/authSchemas';
import type { RegisterRole } from '../types/api';
import type { RegisterBody } from '../lib/api.generated';

interface BasicInfo {
    fullName: string;
    email: string;
    password: string;
    confirm: string;
    avatar: Avatar | null;
}

/** The resized picture: `preview` is shown on screen (a data: URL, which the CSP allows for images), `blob` is what is uploaded. */
interface Avatar {
    preview: string;
    blob: Blob;
}

interface RoleData {
    role: RegisterRole;
    industry: string;
    company: string;
    acceptTerms: boolean;
}

const t = (key: string) => i18n.t(key);

const STEPS = ['Thông tin', 'Loại tài khoản'];

const Stepper = ({ current }: { current: number }) => (
    <ol className="mb-7 flex items-center gap-3 text-sm" aria-label={t('Các bước đăng ký')}>
        {STEPS.map((label, index) => {
            const number = index + 1;
            const done = current > number;
            const active = current === number;

            return (
                <li key={label} aria-current={active ? 'step' : undefined} className="flex items-center gap-2.5">
                    <span
                        className={cx(
                            'flex size-7 items-center justify-center rounded-full border-[1.5px] text-[13px] font-bold',
                            done ? 'border-ink bg-ink text-cream' : active ? 'border-ink bg-ember text-on-ember' : 'border-line-strong text-muted',
                        )}
                    >
                        {done ? <Check className="size-4" aria-hidden="true" /> : number}
                    </span>
                    <span className={cx(active ? 'font-bold text-ink' : 'text-muted')}>{t(label)}</span>
                    {index < STEPS.length - 1 && <span aria-hidden="true" className="mx-1 h-px w-8 bg-line-strong" />}
                </li>
            );
        })}
    </ol>
);

const resizeAvatar = (file: File): Promise<Avatar> =>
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
                const preview = canvas.toDataURL('image/jpeg', 0.8);
                canvas.toBlob((blob) => (blob ? resolve({ preview, blob }) : reject(new Error('Canvas is not available'))), 'image/jpeg', 0.8);
            };
            const result = event.target?.result;
            if (typeof result !== 'string') return reject(new Error('Unreadable image'));
            image.src = result;
        };
        reader.readAsDataURL(file);
    });

/** With a picture, sign-up is multipart (API-06): the same fields plus the file part `avatar`. */
const registerForm = (fields: RegisterBody, avatar: Blob): FormData => {
    const form = new FormData();
    Object.entries(fields).forEach(([name, value]) => form.append(name, String(value)));
    form.append('avatar', avatar, 'avatar.jpg');
    return form;
};

const StepInfo = ({ initial, from, onNext }: { initial: BasicInfo; from: string | undefined; onNext: (info: BasicInfo) => void }) => {
    const {
        register,
        handleSubmit,
        control,
        getValues,
        trigger,
        clearErrors,
        formState: { errors },
    } = useForm({
        resolver: zodResolver(accountSchema),
        defaultValues: { name: initial.fullName, username: initial.email, 'new-password': initial.password, 'confirm-password': initial.confirm },
        reValidateMode: 'onSubmit',
    });
    const [password = '', confirm = ''] = useWatch({ control, name: ['new-password', 'confirm-password'] });
    const [avatar, setAvatar] = useState(initial.avatar);
    const [avatarError, setAvatarError] = useState('');
    const avatarId = useId();

    const pickAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setAvatarError('');
        if (!file.type.startsWith('image/')) return setAvatarError(t('Vui lòng chọn tệp ảnh (JPG, PNG…).'));
        if (file.size > 2 * 1024 * 1024) return setAvatarError(t('Ảnh tối đa 2 MB.'));

        try {
            setAvatar(null);
            setAvatar(await resizeAvatar(file));
        } catch {
            setAvatarError(t('Không đọc được ảnh này. Hãy thử ảnh khác.'));
        }
    };

    // Inline validation: an error goes away while the person types, and a filled field is judged when they leave it. A password change also
    // re-judges a confirmation they already typed.
    const field = (name: 'name' | 'username' | 'new-password' | 'confirm-password') =>
        register(name, {
            onChange: () => clearErrors(name),
            onBlur: () => {
                if (getValues(name)) void trigger(name === 'new-password' && getValues('confirm-password') ? ['new-password', 'confirm-password'] : name);
            },
        });

    const submit = handleSubmit((values) =>
        onNext({ fullName: cleanQuery(values.name), email: cleanQuery(values.username), password: values['new-password'], confirm: values['confirm-password'], avatar }),
    );

    return (
        <>
            <SocialSignIn verb={t('Đăng ký với')} from={from} />
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <div className="flex items-center gap-4">
                    <label htmlFor={avatarId} className="relative block cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
                        {avatar ? (
                            <img src={avatar.preview} alt={t('Ảnh đại diện đã chọn')} className="size-20 rounded-full border border-line object-cover" />
                        ) : (
                            <span className="flex size-20 items-center justify-center rounded-full border-[1.5px] border-dashed border-line-strong bg-sunken text-muted">
                                <UserRound className="size-8" aria-hidden="true" />
                            </span>
                        )}
                        <span className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full bg-ember text-on-ember">
                            <Camera className="size-4" aria-hidden="true" />
                        </span>
                        <input id={avatarId} type="file" accept="image/*" aria-label={t('Chọn ảnh đại diện')} className="sr-only" onChange={pickAvatar} />
                    </label>
                    <div>
                        <p className="text-sm font-semibold">
                            {i18n.t('Ảnh đại diện')} <span className="font-normal text-muted">{t('(tuỳ chọn)')}</span>
                        </p>
                        <p className={cx('text-[13px]', avatarError ? 'font-medium text-danger' : 'text-muted')} role={avatarError ? 'alert' : undefined}>
                            {avatarError || t('Tối đa 2 MB')}
                        </p>
                    </div>
                </div>

                <TextField label={t('Họ và tên')} required {...field('name')} error={errors.name?.message} autoComplete="name" placeholder={t('Nguyễn Văn A')} />
                <TextField
                    label="Email"
                    type="email"
                    required
                    {...field('username')}
                    error={errors.username?.message}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="example@email.com"
                />
                <PasswordField label={t('Mật khẩu')} required {...field('new-password')} error={errors['new-password']?.message} autoComplete="new-password" placeholder={t('Tối thiểu 8 ký tự')} />
                <PasswordStrength password={password} />
                <PasswordField
                    label={t('Xác nhận mật khẩu')}
                    required
                    {...field('confirm-password')}
                    error={errors['confirm-password']?.message}
                    autoComplete="new-password"
                    placeholder={t('Nhập lại mật khẩu')}
                    hint={confirm && confirm === password ? t('Mật khẩu khớp.') : undefined}
                />

                <Button type="submit" size="lg">
                    {t('Tiếp theo')} <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
            </form>
        </>
    );
};

const ROLES: Array<{ value: RegisterRole; icon: LucideIcon; title: string; desc: string }> = [
    { value: 'job_seeker', icon: Briefcase, title: t('Người tìm việc'), desc: t('Tìm kiếm cơ hội nghề nghiệp') },
    { value: 'employer', icon: Building2, title: t('Nhà tuyển dụng'), desc: t('Đăng tin và tìm ứng viên') },
];

const StepRole = ({ onBack, onSubmit, loading, serverError }: { onBack: () => void; onSubmit: (data: RoleData) => void; loading: boolean; serverError: string }) => {
    const industries = useIndustries();
    const {
        register,
        handleSubmit,
        control,
        clearErrors,
        formState: { errors },
    } = useForm({ resolver: zodResolver(roleSchema), defaultValues: { role: null, industry: '', company: '', acceptTerms: false }, reValidateMode: 'onSubmit' });
    const role = useWatch({ control, name: 'role' });

    const submit = handleSubmit((values) => {
        if (values.role) onSubmit({ role: values.role, industry: values.industry, company: cleanQuery(values.company), acceptTerms: true });
    });

    return (
        <form onSubmit={submit} className="flex flex-col gap-5">
            {serverError && <Notice>{serverError}</Notice>}

            <fieldset>
                <legend className="mb-3 text-sm font-semibold">{t('Bạn đang tìm kiếm gì trên JobHot?')}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                    {ROLES.map(({ value, icon: Icon, title, desc }) => (
                        <label
                            key={value}
                            className={cx(
                                'relative flex cursor-pointer flex-col gap-3 rounded-card border-2 p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus',
                                role === value ? 'border-ink bg-sunken' : 'border-line hover:border-line-strong',
                            )}
                        >
                            <input type="radio" value={value} {...register('role', { onChange: () => clearErrors('role') })} className="sr-only" />
                            <span className="flex size-11 items-center justify-center rounded-xl bg-ink text-cream">
                                <Icon className="size-5" aria-hidden="true" />
                            </span>
                            <span>
                                <span className="block text-[15px] font-bold">{title}</span>
                                <span className="block text-[13px] text-muted">{desc}</span>
                            </span>
                            {role === value && (
                                <span className="absolute right-3 top-3 flex size-6 items-center justify-center rounded-full bg-ink text-cream">
                                    <Check className="size-4" aria-hidden="true" />
                                </span>
                            )}
                        </label>
                    ))}
                </div>
                {errors.role && (
                    <p role="alert" className="mt-2 text-[13px] font-medium text-danger">
                        {errors.role.message}
                    </p>
                )}
            </fieldset>

            {role === 'job_seeker' && (
                <SelectField label={t('Ngành nghề quan tâm')} optional hint={t('Để nhận gợi ý việc làm phù hợp.')} {...register('industry')}>
                    <option value="">{t('Chọn ngành nghề')}</option>
                    {industries.map((item) => (
                        <option key={item} value={item}>
                            {t(item)}
                        </option>
                    ))}
                </SelectField>
            )}

            {role === 'employer' && (
                <TextField
                    label={t('Tên công ty')}
                    required
                    hint={t('Bạn có thể cập nhật sau trong hồ sơ công ty.')}
                    {...register('company')}
                    error={errors.company?.message}
                    placeholder={t('Ví dụ: FPT Software')}
                />
            )}

            <Checkbox
                {...register('acceptTerms', { onChange: () => clearErrors('acceptTerms') })}
                error={errors.acceptTerms?.message}
                label={
                    <>
                        {t('Tôi đã đọc và đồng ý với')}{' '}
                        <Link to="/terms" target="_blank" className="font-bold text-ember-deep underline">
                            {t('Điều khoản sử dụng')}
                        </Link>{' '}
                        {t('và')}{' '}
                        <Link to="/privacy" target="_blank" className="font-bold text-ember-deep underline">
                            {t('Chính sách quyền riêng tư')}
                        </Link>
                        .
                    </>
                }
            />

            <div className="flex gap-3 pt-1">
                <Button variant="secondary" size="lg" className="flex-1" onClick={onBack}>
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    {t('Quay lại')}
                </Button>
                <Button type="submit" size="lg" className="flex-[1.4]" loading={loading}>
                    {loading ? t('Đang tạo tài khoản') : t('Hoàn tất đăng ký')}
                </Button>
            </div>
        </form>
    );
};

const Register = () => {
    useTranslation();
    useDocumentTitle(t('Đăng ký'));
    const navigate = useNavigate();
    // NEW-168: passed on to sign-in, which takes the person back there.
    const from = safeReturnPath(useLocation().state?.from);
    const [step, setStep] = useState(1);
    const [basic, setBasic] = useState<BasicInfo>({ fullName: '', email: '', password: '', confirm: '', avatar: null });
    const [loading, setLoading] = useState(false);
    const [serverError, setServerError] = useState('');
    const [avatarSkipped, setAvatarSkipped] = useState(false);

    const goTo = (next: number) => {
        setStep(next);
        window.scrollTo(0, 0);
    };

    const finish = async (roleData: RoleData) => {
        setLoading(true);
        setServerError('');
        const fields = {
            fullName: basic.fullName,
            email: basic.email,
            password: basic.password,
            role: roleData.role,
            industry: roleData.industry,
            company: roleData.company,
            acceptTerms: roleData.acceptTerms,
        } satisfies RegisterBody;
        const result = await rest('/auth/register', { method: 'POST', auth: false, body: basic.avatar ? registerForm(fields, basic.avatar.blob) : fields });
        setLoading(false);
        setAvatarSkipped(result.ok && (result.data as { warning?: string | null } | undefined)?.warning === 'avatar_not_saved');
        result.ok ? goTo(3) : setServerError(result.message || t('Đăng ký thất bại. Vui lòng thử lại.'));
    };

    if (step === 3) {
        return (
            <AuthResult
                tone="success"
                title={t('Đăng ký thành công')}
                actions={
                    <Button size="lg" block onClick={() => navigate('/login', { state: { from } })}>
                        {t('Đăng nhập ngay')}
                    </Button>
                }
            >
                {avatarSkipped && <Notice>{t('Tài khoản đã được tạo, nhưng ảnh đại diện không dùng được. Bạn có thể tải ảnh khác sau khi đăng nhập.')}</Notice>}
                {t('Chào mừng')} {basic.fullName}. {t('Đăng nhập bằng email này để bắt đầu:')} <span className="font-bold text-ink">{basic.email}</span>
            </AuthResult>
        );
    }

    return (
        <AuthCard
            title={step === 1 ? t('Tạo tài khoản') : t('Bạn là ai?')}
            subtitle={step === 1 ? t('Miễn phí, chỉ mất một phút.') : t('Giúp chúng tôi gợi ý đúng cho bạn.')}
            wide
            footer={
                <>
                    {t('Đã có tài khoản?')}{' '}
                    <Link to="/login" state={{ from }} className="rounded-sm font-bold text-ember-deep underline-offset-4 hover:underline focus-ring">
                        {t('Đăng nhập')}
                    </Link>
                </>
            }
        >
            <Stepper current={step} />
            {step === 1 && (
                <StepInfo
                    initial={basic}
                    from={from}
                    onNext={(info) => {
                        setBasic(info);
                        goTo(2);
                    }}
                />
            )}
            {step === 2 && <StepRole onBack={() => goTo(1)} onSubmit={finish} loading={loading} serverError={serverError} />}
        </AuthCard>
    );
};

export default Register;
