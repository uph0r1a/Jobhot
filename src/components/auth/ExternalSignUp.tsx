import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Button from '../ui/Button';
import { TextField } from '../ui/Field';
import { Notice } from '../ui/States';
import { rest } from '../../lib/api';

/** NEW-231: a new Facebook or Zalo person gives an address, then opens the mailed link in this browser. */
const ExternalSignUp = () => {
    const { t } = useTranslation();
    const [params] = useSearchParams();
    const token = params.get('token');
    const [email, setEmail] = useState('');
    const [sent, setSent] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        const result = await rest(token ? '/auth/external-signup/confirm' : '/auth/external-signup', { method: 'POST', body: token ? { token } : { email } });
        setBusy(false);
        if (!result.ok) setError(result.message || t('Không thực hiện được. Vui lòng thử lại.'));
        else if (token) window.location.assign('/login?external=ok');
        else setSent(true);
    };

    if (sent) return <Notice>{t('Đã gửi liên kết. Hãy mở email bằng đúng trình duyệt này.')}</Notice>;

    return (
        <form onSubmit={(event) => void submit(event)} noValidate className="mb-6 flex flex-col gap-3">
            {!token && <TextField label={t('Email của bạn')} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />}
            {error && (
                <p role="alert" className="font-semibold text-danger">
                    {error}
                </p>
            )}
            <Button type="submit" size="lg" disabled={busy}>
                {token ? t('Hoàn tất đăng ký') : t('Gửi liên kết xác nhận')}
            </Button>
        </form>
    );
};

export default ExternalSignUp;
