import i18n from '../i18n';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import TwoFactorSection from '../components/account/TwoFactorSection';
import OpenToWork from '../components/account/OpenToWork';
import ReminderSettings from '../components/account/ReminderSettings';
import LinkedAccounts from '../components/account/LinkedAccounts';
import Button from '../components/ui/Button';
import Dialog from '../components/ui/Dialog';
import { TextField } from '../components/ui/Field';
import { PasswordStrength } from '../components/ui/PasswordField';
import { checkNewPassword } from '../lib/passwordRules';
import { ErrorState, Notice } from '../components/ui/States';
import EmailVerificationNotice from '../components/account/EmailVerificationNotice';
import ConsentNotice from '../components/account/ConsentNotice';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { rest, restDownload, saveBlob } from '../lib/api';
import * as schemas from '../lib/apiSchemas';
import { clearSession, patchSession, useSession } from '../lib/auth';
import { formatDate } from '../lib/format';
import { z } from '../lib/zod';

const card = 'rounded-card border border-line bg-surface p-5 sm:p-6';
// One object for the life of the page: useRest asks again whenever the schema it is given changes.
const SESSIONS = z.array(schemas.session);
const FAILED = 'Không thực hiện được. Vui lòng thử lại.';

/** A readable name for a browser's user-agent string. */
const device = (agent: string) => {
    const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : i18n.t('Trình duyệt khác');
    const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : '';
    return system ? `${browser} · ${system}` : browser;
};

const PasswordSection = () => {
    const { rememberMe } = useSession();
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

    const [typed, setTyped] = useState('');

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const newPassword = String(data.get('next'));
        if (newPassword !== data.get('repeat')) return setResult({ ok: false, text: i18n.t('Hai lần nhập mật khẩu mới không khớp.') });
        const weak = checkNewPassword(newPassword);
        if (weak) return setResult({ ok: false, text: i18n.t(weak) });
        setBusy(true);
        const response = await rest('/me/account/password', { method: 'PUT', body: { currentPassword: data.get('current'), newPassword, rememberMe } });
        setBusy(false);
        if (response.ok) {
            form.reset();
            setTyped('');
        }
        setResult({ ok: response.ok, text: response.ok ? i18n.t('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.') : response.message || i18n.t(FAILED) });
    };

    return (
        <section aria-labelledby="password-heading" className={card}>
            <h2 id="password-heading" className="mb-4 text-2xl">
                {i18n.t('Đổi mật khẩu')}
            </h2>
            <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
                <TextField label={i18n.t('Mật khẩu hiện tại')} name="current" type="password" autoComplete="current-password" required />
                <TextField
                    label={i18n.t('Mật khẩu mới (ít nhất 8 ký tự)')}
                    name="next"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    onChange={(event) => setTyped(event.target.value)}
                />
                <PasswordStrength password={typed} />
                <TextField label={i18n.t('Nhập lại mật khẩu mới')} name="repeat" type="password" autoComplete="new-password" minLength={8} required />
                {result && <Notice tone={result.ok ? 'success' : 'danger'}>{result.text}</Notice>}
                <Button type="submit" loading={busy} className="self-start">
                    {i18n.t('Đổi mật khẩu')}
                </Button>
            </form>
        </section>
    );
};

const EmailSection = () => {
    const { email } = useSession();
    const [pending, setPending] = useState('');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        setResult(null);
        if (!pending) {
            const address = String(data.get('email'));
            const response = await rest('/me/account/email', { method: 'POST', body: { email: address, password: data.get('password') } });
            if (response.ok) setPending(address);
            else setResult({ ok: false, text: response.message || i18n.t(FAILED) });
        } else {
            const response = await rest('/me/account/email/confirm', { method: 'POST', body: { code: data.get('code') }, schema: schemas.email });
            if (response.ok && response.data) {
                patchSession({ email: response.data.email });
                setPending('');
                setResult({ ok: true, text: i18n.t('Đã đổi email.') });
            } else setResult({ ok: false, text: response.message || i18n.t(FAILED) });
        }
        setBusy(false);
    };

    return (
        <section aria-labelledby="email-heading" className={card}>
            <h2 id="email-heading" className="text-2xl">
                {i18n.t('Đổi email')}
            </h2>
            <p className="mb-4 mt-1 break-words text-sm text-muted">
                {i18n.t('Email hiện tại:')} {email}
            </p>
            <form key={pending ? 'code' : 'address'} onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
                {pending ? (
                    <>
                        <p className="break-words">
                            {i18n.t('Chúng tôi đã gửi mã 6 số tới')} {pending}
                            {i18n.t('. Mã có hiệu lực 15 phút.')}
                        </p>
                        <TextField label={i18n.t('Mã xác nhận')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
                    </>
                ) : (
                    <>
                        <TextField label={i18n.t('Email mới')} name="email" type="email" autoComplete="email" required />
                        <TextField label={i18n.t('Mật khẩu')} name="password" type="password" autoComplete="current-password" required />
                    </>
                )}
                {result && <Notice tone={result.ok ? 'success' : 'danger'}>{result.text}</Notice>}
                <div className="flex flex-wrap gap-2">
                    <Button type="submit" loading={busy}>
                        {pending ? i18n.t('Xác nhận') : i18n.t('Gửi mã xác nhận')}
                    </Button>
                    {pending && (
                        <Button variant="ghost" onClick={() => setPending('')}>
                            {i18n.t('Dùng email khác')}
                        </Button>
                    )}
                </div>
            </form>
        </section>
    );
};

const SessionsSection = () => {
    const navigate = useNavigate();
    const { data, error, reload } = useRest('/me/account/sessions', SESSIONS);
    const [failure, setFailure] = useState('');

    const end = async (path: string, everywhere: boolean) => {
        setFailure('');
        const response = await rest(path, { method: 'DELETE' });
        if (!response.ok) return setFailure(response.message || i18n.t(FAILED));
        if (!everywhere) return reload();
        clearSession();
        void navigate('/login');
    };

    return (
        <section aria-labelledby="sessions-heading" className={card}>
            <h2 id="sessions-heading" className="mb-2 text-2xl">
                {i18n.t('Phiên đăng nhập')}
            </h2>
            {error && !data && <ErrorState message={error} onRetry={reload} />}
            {!data && !error && (
                <p role="status" className="text-muted">
                    {i18n.t('Đang tải…')}
                </p>
            )}
            <ul className="divide-y divide-line">
                {data?.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div>
                            <p className="font-semibold">
                                {device(row.userAgent)}
                                {row.current && i18n.t(' (thiết bị này)')}
                            </p>
                            <p className="text-sm text-muted">
                                {i18n.t('Đăng nhập ngày')} {formatDate(row.createdAt)}
                            </p>
                        </div>
                        {!row.current && (
                            <Button variant="secondary" aria-label={i18n.t('Đăng xuất {{value}}', { value: device(row.userAgent) })} onClick={() => void end(`/me/account/sessions/${row.id}`, false)}>
                                {i18n.t('Đăng xuất')}
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
            {failure && <Notice>{failure}</Notice>}
            <Button variant="secondary" className="mt-3" onClick={() => void end('/me/account/sessions', true)}>
                {i18n.t('Đăng xuất khỏi mọi thiết bị')}
            </Button>
        </section>
    );
};

const DataSection = () => {
    const navigate = useNavigate();
    const { role } = useSession();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState('');

    const download = async () => {
        setFailure('');
        const response = await restDownload('/me/account/export');
        if (response.ok && response.blob) saveBlob(response.blob, response.fileName || 'jobhot-data.json');
        else setFailure(response.message || i18n.t(FAILED));
    };

    const remove = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setBusy(true);
        setFailure('');
        const password = new FormData(event.currentTarget).get('password');
        const response = await rest('/me/account/delete', { method: 'POST', body: { password } });
        setBusy(false);
        if (!response.ok) return setFailure(response.message || i18n.t(FAILED));
        clearSession();
        void navigate('/');
    };

    return (
        <section aria-labelledby="data-heading" className={card}>
            <h2 id="data-heading" className="mb-4 text-2xl">
                {i18n.t('Dữ liệu của bạn')}
            </h2>
            <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void download()}>
                    {i18n.t('Tải dữ liệu của tôi')}
                </Button>
                {role !== 'admin' && (
                    <Button variant="dangerSoft" onClick={() => setOpen(true)}>
                        {i18n.t('Xóa tài khoản')}
                    </Button>
                )}
            </div>
            {failure && !open && <Notice className="mt-4">{failure}</Notice>}
            {open && (
                <Dialog
                    title={i18n.t('Xóa tài khoản')}
                    onClose={() => {
                        if (!busy) {
                            setOpen(false);
                            setFailure('');
                        }
                    }}
                >
                    <form onSubmit={(event) => void remove(event)} className="flex flex-col gap-4">
                        <p>
                            {i18n.t(
                                'Không thể hoàn tác. Hồ sơ, CV, ảnh, việc đã lưu và nội dung tin nhắn bạn gửi sẽ bị xóa; tin tuyển dụng của bạn sẽ đóng. Đơn ứng tuyển và hóa đơn được giữ lại mà không còn thông tin cá nhân trong hồ sơ.',
                            )}
                        </p>
                        <TextField label={i18n.t('Nhập mật khẩu để xác nhận')} name="password" type="password" autoComplete="current-password" required />
                        {failure && <Notice>{failure}</Notice>}
                        <Button type="submit" variant="danger" loading={busy}>
                            {i18n.t('Xóa vĩnh viễn')}
                        </Button>
                    </form>
                </Dialog>
            )}
        </section>
    );
};

const Settings = () => {
    const { role } = useSession();
    useDocumentTitle(i18n.t('Cài đặt tài khoản'));
    return (
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-page py-10">
            <h1 className="text-4xl">{i18n.t('Cài đặt tài khoản')}</h1>
            <TwoFactorSection />
            <LinkedAccounts />
            <ReminderSettings />
            {role === 'user' && <OpenToWork />}
            <PasswordSection />
            <EmailSection />
            <SessionsSection />
            <ConsentNotice />
            <EmailVerificationNotice />
            <DataSection />
        </div>
    );
};

export default Settings;
