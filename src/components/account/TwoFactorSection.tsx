import i18n from '../../i18n';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
import { TextField } from '../ui/Field';
import { ErrorState, Notice } from '../ui/States';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import * as api from '../../lib/api.generated';
import { useSession } from '../../lib/auth';

// FEAT-18: two-step sign-in with an authenticator app. Optional for job seekers and employers, required for administrators.
const FAILED = 'Không thực hiện được. Vui lòng thử lại.';

const TwoFactorSection = () => {
    const { role } = useSession();
    const { data, error, reload } = useRest('/me/account/2fa', api.twoFactorStatusDto);
    const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
    const [codes, setCodes] = useState<string[] | null>(null);
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);

    const send = async (event: FormEvent<HTMLFormElement>, run: (form: FormData) => Promise<string>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        setProblem('');
        setProblem(await run(form));
        setBusy(false);
    };

    const start = async (form: FormData) => {
        const response = await rest('/me/account/2fa/setup', { method: 'POST', body: { password: form.get('password') }, schema: api.twoFactorSetupDto });
        if (!response.ok || !response.data) return response.message || i18n.t(FAILED);
        setSetup(response.data);
        return '';
    };

    const enable = async (form: FormData) => {
        const response = await rest('/me/account/2fa/enable', { method: 'POST', body: { code: form.get('code') }, schema: api.recoveryCodesDto });
        if (!response.ok || !response.data) return response.message || i18n.t(FAILED);
        setCodes(response.data.recoveryCodes);
        setSetup(null);
        reload();
        return '';
    };

    const disable = async (form: FormData) => {
        const response = await rest('/me/account/2fa/disable', { method: 'POST', body: { password: form.get('password'), code: form.get('code') } });
        if (!response.ok) return response.message || i18n.t(FAILED);
        setCodes(null);
        reload();
        return '';
    };

    const password = <TextField label={i18n.t('Mật khẩu hiện tại')} name="password" type="password" autoComplete="current-password" required />;
    const code = <TextField label={i18n.t('Mã từ ứng dụng xác thực')} name="code" inputMode="numeric" autoComplete="one-time-code" required />;

    return (
        <section aria-labelledby="two-factor-heading" className="rounded-card border border-line bg-surface p-5 sm:p-6">
            <h2 id="two-factor-heading" className="mb-2 text-2xl">
                {i18n.t('Xác thực 2 bước')}
            </h2>
            {error && !data && <ErrorState message={error} onRetry={reload} />}
            {data && (
                <div className="flex flex-col gap-4">
                    {data.required && !data.enabled && <Notice tone="danger">{i18n.t('Tài khoản quản trị phải bật xác thực 2 bước trước khi dùng trang quản trị.')}</Notice>}
                    {problem && <Notice tone="danger">{problem}</Notice>}

                    {codes && (
                        <div role="status" className="flex flex-col gap-3">
                            <Notice tone="success">
                                {i18n.t('Đã bật. Lưu các mã khôi phục dưới đây ở nơi an toàn: mỗi mã dùng được một lần khi bạn không có điện thoại. Chúng không được hiển thị lại.')}
                            </Notice>
                            <ul aria-label={i18n.t('Mã khôi phục')} className="grid grid-cols-2 gap-2 font-mono text-sm">
                                {codes.map((item) => (
                                    <li key={item} className="rounded-control bg-sunken px-3 py-2">
                                        {item}
                                    </li>
                                ))}
                            </ul>
                            {role === 'admin' && (
                                <Link to="/admin" className="self-start rounded-sm font-bold text-ember-deep underline focus-ring">
                                    {i18n.t('Vào trang quản trị')}
                                </Link>
                            )}
                        </div>
                    )}

                    {data.enabled ? (
                        <>
                            <p>
                                {i18n.t('Đang bật. Còn')} {data.recoveryCodesLeft} {i18n.t('mã khôi phục.')}
                            </p>
                            {!data.required && (
                                <form key="disable" onSubmit={(event) => void send(event, disable)} className="flex flex-col gap-4">
                                    {password}
                                    {code}
                                    <Button type="submit" variant="dangerSoft" loading={busy} className="self-start">
                                        {i18n.t('Tắt xác thực 2 bước')}
                                    </Button>
                                </form>
                            )}
                        </>
                    ) : setup ? (
                        <form key="enable" onSubmit={(event) => void send(event, enable)} className="flex flex-col gap-4">
                            <p>{i18n.t('Trong Google Authenticator hoặc ứng dụng tương tự, chọn thêm tài khoản bằng khóa thiết lập và nhập khóa này:')}</p>
                            <p className="break-all rounded-control bg-sunken px-3 py-2 font-mono">{setup.secret}</p>
                            <a href={setup.uri} className="self-start rounded-sm font-bold text-ember-deep underline focus-ring">
                                {i18n.t('Mở trong ứng dụng xác thực trên máy này')}
                            </a>
                            {code}
                            <Button type="submit" loading={busy} className="self-start">
                                {i18n.t('Xác nhận và bật')}
                            </Button>
                        </form>
                    ) : (
                        <form key="start" onSubmit={(event) => void send(event, start)} className="flex flex-col gap-4">
                            <p className="text-muted">
                                {i18n.t('Ngoài mật khẩu, mỗi lần đăng nhập cần mã 6 số từ điện thoại. Nếu bạn đăng ký bằng Google và chưa có mật khẩu, hãy đặt mật khẩu qua “Quên mật khẩu” trước.')}
                            </p>
                            {password}
                            <Button type="submit" loading={busy} className="self-start">
                                {i18n.t('Bật xác thực 2 bước')}
                            </Button>
                        </form>
                    )}
                </div>
            )}
        </section>
    );
};

export default TwoFactorSection;
