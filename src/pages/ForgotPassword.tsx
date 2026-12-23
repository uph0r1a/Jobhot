import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AuthCard, AuthResult } from '../components/layout/AuthLayout';
import Button from '../components/ui/Button';
import { TextField } from '../components/ui/Field';
import { PasswordField } from '../components/ui/PasswordField';
import { Notice } from '../components/ui/States';
import OtpInput from '../components/ui/OtpInput';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { cleanQuery } from '../lib/format';
import { checkConfirm, checkEmail, checkNewPassword } from '../lib/validation';

type PasswordField = 'password' | 'confirm';

const META = [
    { title: 'Quên mật khẩu', subtitle: 'Nhập email để nhận mã xác nhận.' },
    { title: 'Xác minh email', subtitle: 'Nhập mã gồm 6 chữ số đã gửi tới email của bạn.' },
    { title: 'Mật khẩu mới', subtitle: 'Tạo mật khẩu mới cho tài khoản.' },
];

const EmailStep = ({ onNext }: { onNext: (email: string) => void }) => {
    const [email, setEmail] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const value = cleanQuery(email);
        const problem = checkEmail(value);
        if (problem) return setError(problem);

        setLoading(true);
        const result = await rest('/auth/password-reset', { method: 'POST', auth: false, body: { email: value } });
        setLoading(false);
        result.ok ? onNext(value) : setError(result.message || 'Có lỗi xảy ra. Thử lại sau.');
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <TextField label="Địa chỉ email" name="username" type="email" required value={email} onChange={(event) => { setEmail(event.target.value); setError(''); }} onBlur={() => email && setError(checkEmail(email))} error={error} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="example@email.com" />
            <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang gửi' : 'Gửi mã xác nhận'}</Button>
        </form>
    );
};

const OtpStep = ({ email, onNext }: { email: string; onNext: (verificationToken: string) => void }) => {
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [countdown, setCountdown] = useState(60);
    const [resending, setResending] = useState(false);

    useEffect(() => {
        if (countdown <= 0) return undefined;
        const timer = setTimeout(() => setCountdown((value) => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [countdown]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (code.length !== 6) return setError('Vui lòng nhập đủ mã OTP (6 chữ số).');

        setLoading(true);
        const result = await rest<{ verificationToken?: string }>('/auth/password-reset/verify', { method: 'POST', auth: false, body: { email, otp: code } });
        setLoading(false);

        const token = result.data?.verificationToken;
        if (!result.ok) return setError(result.message || 'Mã OTP không đúng.');
        token ? onNext(token) : setError('Không nhận được mã xác minh từ máy chủ.');
    };

    const resend = async () => {
        setResending(true);
        const result = await rest('/auth/password-reset', { method: 'POST', auth: false, body: { email } });
        setResending(false);
        if (!result.ok) return setError(result.message || 'Không thể gửi lại mã. Thử lại sau.');
        setCountdown(60);
        setCode('');
        setError('');
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <p className="text-[15px] text-muted">Mã OTP đã được gửi tới <span className="font-bold text-ink">{email}</span></p>

            <OtpInput value={code} onChange={(next) => { setCode(next); setError(''); }} error={error} label="Mã OTP gồm 6 chữ số" disabled={loading} focusOnMount />

            <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang xác minh' : 'Xác minh mã OTP'}</Button>

            {countdown > 0 ? (
                <p className="text-center text-sm text-muted" aria-live="polite">Gửi lại mã sau <span className="tnum font-bold text-ink">{countdown}</span> giây</p>
            ) : (
                <Button variant="outline" size="lg" loading={resending} onClick={resend}>Gửi lại mã OTP</Button>
            )}
        </form>
    );
};

const PasswordStep = ({ email, verificationToken, onDone, onExpired }: { email: string; verificationToken: string; onDone: () => void; onExpired: () => void }) => {
    const [form, setForm] = useState({ password: '', confirm: '' });
    const [errors, setErrors] = useState<Partial<Record<PasswordField, string>>>({});
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(false);

    const set = (key: PasswordField) => (event: ChangeEvent<HTMLInputElement>) => { setForm((current) => ({ ...current, [key]: event.target.value })); setErrors((current) => ({ ...current, [key]: '' })); };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const next: Partial<Record<PasswordField, string>> = { password: checkNewPassword(form.password), confirm: checkConfirm(form.confirm, form.password) };
        setErrors(next);
        if (next.password || next.confirm) return;

        setLoading(true);
        const result = await rest('/auth/password-reset/confirm', { method: 'POST', auth: false, body: { email, password: form.password, verificationToken } });
        setLoading(false);
        if (result.ok) return onDone();
        // the verified code is single use and short lived: once the API says so, the only way on is a new code
        if (result.code === 'auth.reset_token_invalid') return onExpired();
        setServerError(result.message || 'Đặt lại mật khẩu thất bại. Vui lòng thử lại.');
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            {serverError && <Notice>{serverError}</Notice>}
            {/* the account name, so a password manager updates the right entry instead of saving a new one */}
            <input type="text" name="username" value={email} readOnly autoComplete="username" tabIndex={-1} aria-hidden="true" className="sr-only" />
            <PasswordField label="Mật khẩu mới" name="new-password" required value={form.password} onChange={set('password')} onBlur={() => form.password && setErrors((current) => ({ ...current, password: checkNewPassword(form.password) }))} error={errors.password} autoComplete="new-password" placeholder="Tối thiểu 8 ký tự" />
            <PasswordField label="Xác nhận mật khẩu mới" name="confirm-password" required value={form.confirm} onChange={set('confirm')} onBlur={() => form.confirm && setErrors((current) => ({ ...current, confirm: checkConfirm(form.confirm, form.password) }))} error={errors.confirm} autoComplete="new-password" placeholder="Nhập lại mật khẩu" />
            <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang lưu' : 'Đặt mật khẩu mới'}</Button>
        </form>
    );
};

const ForgotPassword = () => {
    useDocumentTitle('Quên mật khẩu');
    const navigate = useNavigate();
    const [step, setStep] = useState(0);
    const [email, setEmail] = useState('');
    const [token, setToken] = useState('');

    if (step === 3) {
        return (
            <AuthResult tone="success" title="Đặt lại thành công" actions={<Button size="lg" block onClick={() => navigate('/login')}>Đăng nhập</Button>}>
                Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.
            </AuthResult>
        );
    }

    if (step === 4) {
        return (
            <AuthResult
                tone="failure"
                title="Phiên đặt lại đã hết hạn"
                actions={<>
                    <Button size="lg" block onClick={() => { setToken(''); setStep(0); }}>Nhận mã mới</Button>
                    <Button variant="outline" size="lg" block onClick={() => navigate('/login')}>Quay lại đăng nhập</Button>
                </>}
            >
                Mã xác minh chỉ dùng được một lần và trong thời gian ngắn. Hãy yêu cầu mã mới để tiếp tục; mật khẩu hiện tại của bạn chưa bị thay đổi.
            </AuthResult>
        );
    }

    return (
        <AuthCard title={META[step]?.title ?? ''} subtitle={META[step]?.subtitle} footer={<Link to="/login" className="inline-flex min-h-11 items-center rounded-sm font-bold text-ember-deep underline-offset-4 hover:underline focus-ring">Quay lại đăng nhập</Link>}>
            {step > 0 && (
                <button type="button" onClick={() => setStep(step - 1)} className="-mt-3 mb-5 inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-muted hover:text-ink focus-ring">
                    <ArrowLeft className="size-4" aria-hidden="true" />Quay lại
                </button>
            )}
            {step === 0 && <EmailStep onNext={(value) => { setEmail(value); setStep(1); }} />}
            {step === 1 && <OtpStep email={email} onNext={(value) => { setToken(value); setStep(2); }} />}
            {step === 2 && <PasswordStep email={email} verificationToken={token} onDone={() => setStep(3)} onExpired={() => setStep(4)} />}
        </AuthCard>
    );
};

export default ForgotPassword;
