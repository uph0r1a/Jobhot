import i18n from '../i18n';
import { useTranslation } from 'react-i18next';
import { lazy, Suspense, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthCard } from '../components/layout/AuthLayout';
import Button from '../components/ui/Button';
import { TextField, Checkbox } from '../components/ui/Field';
import { PasswordField } from '../components/ui/PasswordField';
import SocialSignIn from '../components/ui/SocialSignIn';
import { Notice } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { homePathFor, saveSession } from '../lib/auth';
import { cleanQuery } from '../lib/format';
import { safeReturnPath } from '../lib/returnTo';
import { loginSchema, type LoginValues } from '../lib/formSchemas';
import { fieldErrors } from '../lib/zod';
import * as schemas from '../lib/apiSchemas';
import type { LoginRequest } from '../lib/api.generated';

// Only needed when coming back from an outside sign-in, so it is not part of the first download.
const ExternalSignInResult = lazy(() => import('../components/auth/ExternalSignInResult'));

type LoginField = 'email' | 'password' | 'rememberMe';

const t = (key: string) => i18n.t(key);

const Login = () => {
    useTranslation();
    useDocumentTitle(t('Đăng nhập'));
    const navigate = useNavigate();
    const location = useLocation();
    const from = safeReturnPath(location.state?.from);
    const [form, setForm] = useState<LoginValues>({ email: '', password: '', rememberMe: false });
    const [errors, setErrors] = useState<Partial<Record<LoginField, string>>>({});
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(false);
    // FEAT-18: null until the API says this account needs a second step.
    const [code, setCode] = useState<string | null>(null);

    const set = (key: LoginField) => (event: ChangeEvent<HTMLInputElement>) => {
        setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
        setErrors((current) => ({ ...current, [key]: '' }));
        setServerError('');
        // Another account may not have a second step.
        if (key !== 'rememberMe') setCode(null);
    };

    // Inline validation: a field is judged when the person leaves it (never while still typing, never when untouched and empty), and the whole form on submit.
    const blur = (key: 'email' | 'password') => () => {
        if (form[key]) setErrors((current) => ({ ...current, [key]: fieldErrors(loginSchema, form)[key] ?? '' }));
    };

    const validate = () => {
        const next = fieldErrors(loginSchema, form);
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setServerError('');
        if (!validate()) return;

        setLoading(true);
        const email = cleanQuery(form.email);
        const result = await rest('/auth/login', { schema: schemas.login, method: 'POST', auth: false, body: { email, password: form.password, rememberMe: form.rememberMe, ...(code ? { code } : {}) } satisfies LoginRequest });
        setLoading(false);

        if (result.code === 'auth.two_factor_required') {
            setCode('');
            return;
        }

        if (!result.ok || !result.data?.user) {
            setServerError(result.message || t('Đăng nhập thất bại. Vui lòng thử lại.'));
            return;
        }

        const { user } = result.data;
        const { role, name } = user;
        saveSession({ role, name, email, industry: user.industry ?? undefined, company: user.company ?? undefined, avatar: user.avatar ?? undefined, rememberMe: form.rememberMe });

        void navigate((role === 'user' || sessionStorage.getItem('jobhot.expired')) && from ? from : homePathFor(role), { replace: true });
    };

    return (
        <AuthCard
            title={t('Đăng nhập')}
            subtitle={t('Chào mừng bạn quay trở lại.')}
            footer={<>{t('Chưa có tài khoản?')}<Link to="/register" state={{ from }} className="rounded-sm font-bold text-ember-deep underline-offset-4 hover:underline focus-ring">{t('Đăng ký ngay')}</Link></>}
        >
            {(location.search.includes('external')) && (
                <Suspense fallback={null}>
                    <ExternalSignInResult />
                </Suspense>
            )}
            <SocialSignIn from={from} />
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                {serverError && <Notice>{serverError}</Notice>}

                <TextField label="Email" name="username" type="email" required value={form.email} onChange={set('email')} onBlur={blur('email')} error={errors.email} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="example@email.com" />

                <div className="flex flex-col gap-1.5">
                    <PasswordField label={t('Mật khẩu')} name="password" required value={form.password} onChange={set('password')} onBlur={blur('password')} error={errors.password} autoComplete="current-password" placeholder={t('Mật khẩu của bạn')} />
                    <Link to="/forgot-password" className="inline-flex min-h-11 items-center self-end rounded-sm text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">{t('Quên mật khẩu?')}</Link>
                </div>

                {code !== null && (
                    <TextField label={t('Mã xác thực 2 bước (hoặc mã khôi phục)')} name="code" required value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" />
                )}

                <Checkbox label={t('Nhớ tài khoản')} checked={form.rememberMe} onChange={set('rememberMe')} />

                <Button type="submit" size="lg" loading={loading}>{loading ? t('Đang đăng nhập') : t('Đăng nhập')}</Button>
            </form>
        </AuthCard>
    );
};

export default Login;
