import i18n from '../i18n';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/ui/Button';
import { Notice } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';

/** FEAT-05: the page the mailed link opens. Confirming takes a click, so a mail scanner that opens links confirms nothing. */
const VerifyEmail = () => {
    useDocumentTitle(i18n.t('Xác nhận email'));
    const [state, setState] = useState<'ready' | 'busy' | 'done'>('ready');
    const [error, setError] = useState('');

    const confirm = async () => {
        setState('busy');
        setError('');
        let token = '';
        try {
            token = decodeURIComponent(window.location.hash.slice(1));
        } catch {
            // a mangled link: the server says so
        }
        const result = await rest('/auth/verify-email', { method: 'POST', body: { token }, auth: false });
        if (result.ok) setState('done');
        else {
            setState('ready');
            setError(result.message || i18n.t('Không xác nhận được. Hãy thử lại.'));
        }
    };

    return (
        <div className="mx-auto max-w-md px-page py-16 text-center">
            <h1 className="text-4xl">{i18n.t('Xác nhận email')}</h1>
            {state === 'done' ? (
                <p role="status" className="mt-4">
                    {i18n.t('Email đã được xác nhận.')}{' '}
                    <Link to="/jobs" className="font-semibold text-ember-deep underline">
                        {i18n.t('Xem việc làm')}
                    </Link>
                </p>
            ) : (
                <Button size="lg" className="mt-6" loading={state === 'busy'} onClick={() => void confirm()}>
                    {i18n.t('Xác nhận email của tôi')}
                </Button>
            )}
            {error && (
                <Notice className="mt-4">
                    {error} {i18n.t('Đăng nhập rồi mở trang Cài đặt để gửi lại.')}
                </Notice>
            )}
        </div>
    );
};

export default VerifyEmail;
