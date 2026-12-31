import i18n from '../../i18n';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Button from '../ui/Button';
import ExternalSignUp from './ExternalSignUp';
import { TextField } from '../ui/Field';
import { Notice } from '../ui/States';
import { rest } from '../../lib/api';
import * as api from '../../lib/api.generated';
import { homePathFor, saveSession } from '../../lib/auth';
import { takeReturnPath } from '../../lib/returnTo';
import * as schemas from '../../lib/apiSchemas';

// FEAT-18: where the API sends the browser after "Continue with Google". The session is already in the HttpOnly cookie (no token ever
// reaches the address or script); this reads who it belongs to. A second step is asked for here when the account has one.
const ERRORS: Record<string, string> = {
    get 'auth.suspended'() {
        return i18n.t('Tài khoản của bạn đã bị khóa.');
    },
    get 'external.use_password'() {
        return i18n.t('Tài khoản này cần đăng nhập bằng email và mật khẩu.');
    },
    get 'external.email_unverified'() {
        return i18n.t('Google chưa xác minh email này.');
    },
    get cancelled() {
        return i18n.t('Bạn đã hủy đăng nhập bằng Google.');
    },
    get expired() {
        return i18n.t('Phiên đăng nhập bằng Google đã hết hạn. Vui lòng thử lại.');
    },
};

interface User {
    role: 'user' | 'employer' | 'admin';
    name: string;
    email: string;
    industry?: string | null;
    company?: string | null;
    avatar?: string | null;
}

const SignedIn = () => {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const result = params.get('external');
    const failure = params.get('external_error');
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);

    const enter = (user: User) => {
        const { role, name, email } = user;
        saveSession({ role, name, email, industry: user.industry ?? undefined, company: user.company ?? undefined, avatar: user.avatar ?? undefined, rememberMe: false });
        const from = takeReturnPath(); // taken for every role, so it cannot send a later sign-in somewhere old
        void navigate(role === 'user' && from ? from : homePathFor(role), { replace: true });
    };

    useEffect(() => {
        if (result !== 'ok' && result !== 'linked') return;
        void rest('/me', { schema: schemas.sessionUser, auth: false }).then((response) => {
            if (response.ok && response.data) enter(response.data);
            else setProblem(i18n.t('Không đăng nhập được. Vui lòng thử lại.'));
        });
        // Once per arrival.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [result]);

    const confirm = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const code = new FormData(event.currentTarget).get('code');
        setBusy(true);
        setProblem('');
        const response = await rest('/auth/external-2fa', { method: 'POST', auth: false, body: { code }, schema: api.loginResponse });
        setBusy(false);
        if (response.ok && response.data) enter(response.data.user);
        else setProblem(response.message || i18n.t('Không xác thực được.'));
    };

    if (failure !== null)
        return (
            <div className="mb-5">
                <Notice>{ERRORS[failure] ?? i18n.t('Không đăng nhập được bằng Google. Vui lòng thử lại.')}</Notice>
            </div>
        );

    return (
        <div className="mb-5 flex flex-col gap-4">
            {result === 'linked' && <Notice tone="success">{i18n.t('Đã liên kết với Google. Mật khẩu cũ không còn dùng được; muốn đặt mật khẩu mới, dùng “Quên mật khẩu”.')}</Notice>}
            {problem && <Notice>{problem}</Notice>}
            {result === '2fa' && (
                <form onSubmit={(event) => void confirm(event)} className="flex flex-col gap-4">
                    <TextField label={i18n.t('Mã xác thực 2 bước (hoặc mã khôi phục)')} name="code" autoComplete="one-time-code" required />
                    <Button type="submit" loading={busy}>
                        {i18n.t('Xác nhận')}
                    </Button>
                </form>
            )}
        </div>
    );
};

const ExternalSignInResult = () => {
    const [params] = useSearchParams();
    const step = params.get('external');
    return step === 'email' || step === 'confirm' ? <ExternalSignUp /> : <SignedIn />;
};

export default ExternalSignInResult;
