import i18n from '../../i18n';
import { useEffect, useState } from 'react';
import * as z from 'zod/mini';
import Button from '../ui/Button';
import { rest } from '../../lib/api';

const schema = z.object({ required: z.boolean() });

/** FEAT-05: shown only while the signed-in account still has to confirm its address. A failed check shows nothing. */
const EmailVerificationNotice = () => {
    const [required, setRequired] = useState(false);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        void rest('/email-verification', { schema }).then((result) => setRequired(result.ok && !!result.data?.required));
    }, []);

    if (!required) return null;

    const resend = async () => {
        setBusy(true);
        const result = await rest('/email-verification/resend', { method: 'POST' });
        setMessage(result.ok ? i18n.t('Đã gửi lại. Hãy kiểm tra hộp thư (cả thư rác).') : result.message || i18n.t('Không gửi được. Hãy thử lại.'));
        setBusy(false);
    };

    return (
        <section aria-label={i18n.t('Xác nhận email')} className="rounded-card border border-line-strong bg-sunken p-4 text-sm">
            <p className="font-semibold">{i18n.t('Hãy xác nhận email của bạn. Cho đến khi đó, bạn chưa thể ứng tuyển hoặc đăng tin.')}</p>
            <Button variant="secondary" size="sm" className="mt-3 h-11" loading={busy} onClick={() => void resend()}>
                {i18n.t('Gửi lại email xác nhận')}
            </Button>
            <p role="status" className="mt-2">
                {message}
            </p>
        </section>
    );
};

export default EmailVerificationNotice;
