import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import i18n from '../../i18n';
import { rest } from '../../lib/api';
import * as api from '../../lib/api.generated';
import { useSession } from '../../lib/auth';
import { LEGAL_VERSION } from '../../lib/legal';
import Button from '../ui/Button';

/** SEC-20: shown to an account with no stored consent. The box starts empty: only a tick and a press count. A failed check shows nothing. */
const Ask = () => {
    const [required, setRequired] = useState(false);
    const [agreed, setAgreed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');

    useEffect(() => {
        void rest('/me/consent', { schema: api.consentStatus }).then((result) => setRequired(result.ok && !!result.data?.required));
    }, []);

    if (!required) return null;

    const accept = async () => {
        setBusy(true);
        setMessage('');
        // The version of the text this build shows: the server refuses it when the text has moved on.
        const result = await rest('/me/consent', { method: 'POST', body: { version: LEGAL_VERSION } });
        setBusy(false);
        if (result.ok) setRequired(false);
        else setMessage(result.message || i18n.t('Không lưu được. Hãy thử lại.'));
    };

    return (
        <section aria-label={i18n.t('Đồng ý xử lý dữ liệu')} className="rounded-card border border-line-strong bg-sunken p-4 text-sm">
            <p className="font-semibold">{i18n.t('Chúng tôi chưa có ghi nhận bạn đồng ý. Cho đến khi đó, bạn chưa thể cập nhật hồ sơ, ứng tuyển, đăng tin hay nhắn tin.')}</p>
            <p className="mt-2 flex flex-wrap gap-x-4">
                <Link to="/terms" className="inline-flex min-h-11 min-w-11 items-center rounded-sm font-bold text-ember-deep underline focus-ring">
                    {i18n.t('Điều khoản sử dụng')}
                </Link>
                <Link to="/privacy" className="inline-flex min-h-11 min-w-11 items-center rounded-sm font-bold text-ember-deep underline focus-ring">
                    {i18n.t('Chính sách quyền riêng tư')}
                </Link>
            </p>
            <label className="mt-2 flex min-h-11 items-center gap-3">
                <input type="checkbox" className="size-5 shrink-0" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
                <span>{i18n.t('Tôi đã đọc và đồng ý, gồm việc xử lý dữ liệu cá nhân của tôi theo chính sách này.')}</span>
            </label>
            <Button size="sm" className="mt-2 h-11" disabled={!agreed} loading={busy} onClick={() => void accept()}>
                {i18n.t('Đồng ý')}
            </Button>
            <p role="status" className="mt-2">
                {message}
            </p>
            <p className="text-muted">{i18n.t('Không đồng ý? Bạn vẫn tải được dữ liệu và xóa tài khoản ở trang Cài đặt tài khoản.')}</p>
        </section>
    );
};

const ConsentNotice = () => {
    const { role } = useSession();
    return role === 'user' || role === 'employer' ? <Ask /> : null;
};

export default ConsentNotice;
