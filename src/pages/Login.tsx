import { useState, type ChangeEvent, type FormEvent } from 'react';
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
import { checkEmail, checkLoginPassword } from '../lib/validation';
import type { LoginResponse } from '../types/rest';

type LoginField = 'email' | 'password' | 'rememberMe';

const Login = () => {
    useDocumentTitle('Đăng nhập');
    const navigate = useNavigate();
    const location = useLocation();
    const [form, setForm] = useState({ email: '', password: '', rememberMe: false });
    const [errors, setErrors] = useState<Partial<Record<LoginField, string>>>({});
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(false);

    const set = (key: LoginField) => (event: ChangeEvent<HTMLInputElement>) => {
        setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
        setErrors((current) => ({ ...current, [key]: '' }));
        setServerError('');
    };

    const check = { email: () => checkEmail(form.email), password: () => checkLoginPassword(form.password) };

    // Inline validation: a field is judged when the person leaves it (never while still typing, never when untouched and empty), and the whole form on submit.
    const blur = (key: 'email' | 'password') => () => {
        if (form[key]) setErrors((current) => ({ ...current, [key]: check[key]() }));
    };

    const validate = () => {
        const next: Partial<Record<LoginField, string>> = { email: check.email(), password: check.password() };
        setErrors(next);
        return !next.email && !next.password;
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setServerError('');
        if (!validate()) return;

        setLoading(true);
        const email = cleanQuery(form.email);
        const result = await rest<LoginResponse>('/auth/login', { method: 'POST', auth: false, body: { email, password: form.password, rememberMe: form.rememberMe } });
        setLoading(false);

        if (!result.ok || !result.data?.user) {
            setServerError(result.message || 'Đăng nhập thất bại. Vui lòng thử lại.');
            return;
        }

        const { user } = result.data;
        const { role, name } = user;
        saveSession({ role, name, email, industry: user.industry ?? undefined, company: user.company ?? undefined, avatar: user.avatar ?? undefined, rememberMe: form.rememberMe });

        const from = location.state?.from;
        void navigate(role === 'user' && from && from !== '/login' ? from : homePathFor(role), { replace: true });
    };

    return (
        <AuthCard
            title="Đăng nhập"
            subtitle="Chào mừng bạn quay trở lại."
            footer={<>Chưa có tài khoản? <Link to="/register" className="rounded-sm font-bold text-ember-deep underline-offset-4 hover:underline focus-ring">Đăng ký ngay</Link></>}
        >
            <SocialSignIn />
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                {serverError && <Notice>{serverError}</Notice>}

                <TextField label="Email" name="username" type="email" required value={form.email} onChange={set('email')} onBlur={blur('email')} error={errors.email} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="example@email.com" />

                <div className="flex flex-col gap-1.5">
                    <PasswordField label="Mật khẩu" name="password" required value={form.password} onChange={set('password')} onBlur={blur('password')} error={errors.password} autoComplete="current-password" placeholder="Mật khẩu của bạn" />
                    <Link to="/forgot-password" className="inline-flex min-h-11 items-center self-end rounded-sm text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">Quên mật khẩu?</Link>
                </div>

                <Checkbox label="Nhớ tài khoản" checked={form.rememberMe} onChange={set('rememberMe')} />

                <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang đăng nhập' : 'Đăng nhập'}</Button>
            </form>
        </AuthCard>
    );
};

export default Login;
