import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthCard } from '../components/layout/AuthLayout';
import Button from '../components/ui/Button';
import { TextField, Checkbox } from '../components/ui/Field';
import { PasswordField } from '../components/ui/PasswordField';
import { Notice } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { homePathFor, saveSession } from '../lib/auth';
import { cleanQuery } from '../lib/format';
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

    const validate = () => {
        const next: Partial<Record<LoginField, string>> = {};
        if (!cleanQuery(form.email)) next.email = 'Vui lòng nhập email.';
        else if (!/\S+@\S+\.\S+/.test(form.email)) next.email = 'Email không hợp lệ.';
        if (!form.password) next.password = 'Vui lòng nhập mật khẩu.';
        else if (form.password.length < 6) next.password = 'Mật khẩu tối thiểu 6 ký tự.';
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setServerError('');
        if (!validate()) return;

        setLoading(true);
        const email = cleanQuery(form.email);
        const result = await rest<LoginResponse>('/auth/login', { method: 'POST', auth: false, body: { email, password: form.password } });
        setLoading(false);

        if (!result.ok || !result.data?.accessToken) {
            setServerError(result.message || 'Đăng nhập thất bại. Vui lòng thử lại.');
            return;
        }

        const { accessToken, user } = result.data;
        const { role, name } = user;
        saveSession({ token: accessToken, role, name, email, industry: user.industry ?? undefined, company: user.company ?? undefined, avatar: user.avatar ?? undefined, rememberMe: form.rememberMe });

        const from = location.state?.from;
        void navigate(role === 'user' && from && from !== '/login' ? from : homePathFor(role), { replace: true });
    };

    return (
        <AuthCard
            title="Đăng nhập"
            subtitle="Chào mừng bạn quay trở lại."
            footer={<>Chưa có tài khoản? <Link to="/register" className="rounded-sm font-bold text-ember-deep underline-offset-4 hover:underline focus-ring">Đăng ký ngay</Link></>}
        >
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                {serverError && <Notice>{serverError}</Notice>}

                <TextField label="Email" type="email" required value={form.email} onChange={set('email')} error={errors.email} autoComplete="email" placeholder="example@email.com" />

                <div className="flex flex-col gap-1.5">
                    <PasswordField label="Mật khẩu" required value={form.password} onChange={set('password')} error={errors.password} autoComplete="current-password" placeholder="Mật khẩu của bạn" />
                    <Link to="/forgot-password" className="inline-flex min-h-11 items-center self-end rounded-sm text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">Quên mật khẩu?</Link>
                </div>

                <Checkbox label="Nhớ tài khoản" checked={form.rememberMe} onChange={set('rememberMe')} />

                <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang đăng nhập' : 'Đăng nhập'}</Button>
            </form>
        </AuthCard>
    );
};

export default Login;
