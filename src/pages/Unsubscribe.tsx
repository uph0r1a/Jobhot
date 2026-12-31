import i18n from '../i18n';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Button from '../components/ui/Button';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';

/** Where the "stop these e-mails" link of a job alert lands (FEAT-15). The button does the work: mail scanners open links, and must not unsubscribe anyone. */
const Unsubscribe = () => {
    useDocumentTitle(i18n.t('Hủy nhận email'));
    const [params] = useSearchParams();
    const [state, setState] = useState<'ask' | 'busy' | 'done'>('ask');
    const [error, setError] = useState('');
    const id = Number(params.get('s'));
    const token = params.get('t') ?? '';

    const stop = async () => {
        setState('busy');
        setError('');
        const result = await rest('/alerts/unsubscribe', { method: 'POST', auth: false, body: { id, token } });
        setState(result.ok ? 'done' : 'ask');
        if (!result.ok) setError(result.message || i18n.t('Không hủy được. Vui lòng thử lại.'));
    };

    return (
        <div className="mx-auto max-w-reading px-page py-16 text-center">
            <h1 className="mb-4 text-3xl">{i18n.t('Hủy nhận email việc làm')}</h1>
            {!id || !token ? (
                <p role="alert">{i18n.t('Liên kết không đầy đủ. Hãy bấm lại liên kết trong email.')}</p>
            ) : state === 'done' ? (
                <p role="status">{i18n.t('Bạn sẽ không nhận email cho tìm kiếm này nữa.')}</p>
            ) : (
                <>
                    <p className="mb-6 text-muted">{i18n.t('Ngừng gửi email việc làm mới cho tìm kiếm trong liên kết này?')}</p>
                    {error && (
                        <p role="alert" className="mb-4 text-danger">
                            {error}
                        </p>
                    )}
                    <Button size="lg" loading={state === 'busy'} onClick={() => void stop()}>
                        {i18n.t('Ngừng nhận email')}
                    </Button>
                </>
            )}
            <p className="mt-8">
                <Link to="/jobs" className="font-semibold text-ember-deep underline underline-offset-4 focus-ring">
                    {i18n.t('Đến trang việc làm')}
                </Link>
            </p>
        </div>
    );
};

export default Unsubscribe;
