import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AuthCard } from '../components/layout/AuthLayout';
import Button from '../components/ui/Button';
import { TextField } from '../components/ui/Field';
import { PasswordField } from '../components/ui/PasswordField';
import { Notice } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { cleanQuery, cx } from '../lib/format';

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
        if (!value) return setError('Vui lòng nhập email.');
        if (!/\S+@\S+\.\S+/.test(value)) return setError('Email không hợp lệ.');

        setLoading(true);
        const result = await rest('/auth/password-reset', { method: 'POST', auth: false, body: { email: value } });
        setLoading(false);
        result.ok ? onNext(value) : setError(result.message || 'Có lỗi xảy ra. Thử lại sau.');
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <TextField label="Địa chỉ email" type="email" required value={email} onChange={(event) => { setEmail(event.target.value); setError(''); }} error={error} autoComplete="email" placeholder="example@email.com" />
            <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang gửi' : 'Gửi mã xác nhận'}</Button>
        </form>
    );
};

const OtpStep = ({ email, onNext }: { email: string; onNext: (verificationToken: string) => void }) => {
    const [digits, setDigits] = useState(['', '', '', '', '', '']);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [countdown, setCountdown] = useState(60);
    const [resending, setResending] = useState(false);
    const inputs = useRef<Array<HTMLInputElement | null>>([]);

    useEffect(() => {
        if (countdown <= 0) return undefined;
        const timer = setTimeout(() => setCountdown((value) => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [countdown]);

    const change = (index: number, value: string) => {
        if (!/^\d?$/.test(value)) return;
        setDigits((current) => current.map((digit, position) => (position === index ? value : digit)));
        setError('');
        value && index < 5 && inputs.current[index + 1]?.focus();
    };

    const keyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Backspace') {
            event.preventDefault();
            setDigits((current) => current.map((digit, position) => (position === index ? '' : digit)));
            index > 0 && inputs.current[index - 1]?.focus();
        }
        if (event.key === 'ArrowLeft' && index > 0) inputs.current[index - 1]?.focus();
        if (event.key === 'ArrowRight' && index < 5) inputs.current[index + 1]?.focus();
    };

    const paste = (event: ClipboardEvent<HTMLInputElement>) => {
        event.preventDefault();
        const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
        if (!pasted) return;
        setDigits((current) => current.map((digit, position) => pasted[position] ?? digit));
        inputs.current[Math.min(pasted.length, 5)]?.focus();
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const code = digits.join('');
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
        setDigits(['', '', '', '', '', '']);
        setError('');
        inputs.current[0]?.focus();
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            {error && <Notice>{error}</Notice>}
            <p className="text-[15px] text-muted">Mã OTP đã được gửi tới <span className="font-bold text-ink">{email}</span></p>

            <div className="flex justify-between gap-2" role="group" aria-label="Mã OTP gồm 6 chữ số">
                {digits.map((digit, index) => (
                    <input
                        key={index}
                        ref={(element) => { inputs.current[index] = element; }}
                        value={digit}
                        onChange={(event) => change(index, event.target.value)}
                        onKeyDown={(event) => keyDown(index, event)}
                        onPaste={paste}
                        type="text"
                        inputMode="numeric"
                        maxLength={1}
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        aria-label={`Chữ số ${index + 1}`}
                        className={cx('tnum h-14 w-full min-w-0 rounded-control border bg-surface text-center text-2xl font-bold focus-ring', error ? 'border-danger' : 'border-line-strong')}
                    />
                ))}
            </div>

            <Button type="submit" size="lg" loading={loading}>{loading ? 'Đang xác minh' : 'Xác minh mã OTP'}</Button>

            {countdown > 0 ? (
                <p className="text-center text-sm text-muted" aria-live="polite">Gửi lại mã sau <span className="tnum font-bold text-ink">{countdown}</span> giây</p>
            ) : (
                <Button variant="outline" size="lg" loading={resending} onClick={resend}>Gửi lại mã OTP</Button>
            )}
        </form>
    );
};

const PasswordStep = ({ email, verificationToken, onDone }: { email: string; verificationToken: string; onDone: () => void }) => {
    const [form, setForm] = useState({ password: '', confirm: '' });
    const [errors, setErrors] = useState<Partial<Record<PasswordField, string>>>({});
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(false);

    const set = (key: PasswordField) => (event: ChangeEvent<HTMLInputElement>) => { setForm((current) => ({ ...current, [key]: event.target.value })); setErrors((current) => ({ ...current, [key]: '' })); };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const next: Partial<Record<PasswordField, string>> = {};
        if (form.password.length < 8) next.password = 'Mật khẩu tối thiểu 8 ký tự.';
        if (form.password !== form.confirm) next.confirm = 'Mật khẩu không khớp.';
        setErrors(next);
        if (Object.keys(next).length) return;

        setLoading(true);
        const result = await rest('/auth/password-reset/confirm', { method: 'POST', auth: false, body: { email, password: form.password, verificationToken } });
        setLoading(false);
        result.ok ? onDone() : setServerError(result.message || 'Đặt lại mật khẩu thất bại. Vui lòng thử lại.');
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            {serverError && <Notice>{serverError}</Notice>}
            <PasswordField label="Mật khẩu mới" required value={form.password} onChange={set('password')} error={errors.password} autoComplete="new-password" placeholder="Tối thiểu 8 ký tự" />
            <PasswordField label="Xác nhận mật khẩu mới" required value={form.confirm} onChange={set('confirm')} error={errors.confirm} autoComplete="new-password" placeholder="Nhập lại mật khẩu" />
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
            <AuthCard title="Đặt lại thành công" subtitle="Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.">
                <Button size="lg" block onClick={() => navigate('/login')}>Đăng nhập</Button>
            </AuthCard>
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
            {step === 2 && <PasswordStep email={email} verificationToken={token} onDone={() => setStep(3)} />}
        </AuthCard>
    );
};

export default ForgotPassword;
