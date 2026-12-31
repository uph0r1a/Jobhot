import i18n from '../../i18n';
import { useState } from 'react';
import { rest } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { AppliedJob } from '../../types/api';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { statusOf } from './status';

const DECIDED = ['hired', 'rejected', 'withdrawn'];

/** FEAT-03: when each status changed, and taking the application back. */
const ApplicationProgress = ({ application, onWithdrawn }: { application: AppliedJob; onWithdrawn: () => void }) => {
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const withdraw = async () => {
        setBusy(true);
        setError('');
        const result = await rest(`/me/applications/${application.id}`, { method: 'DELETE' });
        setBusy(false);
        setConfirming(false);
        if (result.ok) return onWithdrawn();
        setError(result.message || i18n.t('Không rút được đơn. Hãy thử lại.'));
    };

    return (
        <>
            {!!application.history?.length && (
                <ol aria-label={i18n.t('Diễn biến đơn {{title}}', { title: application.title })} className="mt-2 border-l-2 border-line pl-3 text-sm text-muted">
                    {application.history.map((event) => (
                        <li key={`${event.at}${event.status}`}>
                            {statusOf(event.status).label} · <span className="tnum">{formatDate(event.at)}</span>
                        </li>
                    ))}
                </ol>
            )}
            {!DECIDED.includes(application.status) && (
                <Button variant="secondary" className="mt-3" onClick={() => setConfirming(true)}>
                    {i18n.t('Rút đơn')}
                </Button>
            )}
            {error && (
                <p role="alert" className="mt-2 text-sm text-danger">
                    {error}
                </p>
            )}
            {confirming && (
                <Dialog title={i18n.t('Rút đơn ứng tuyển?')} onClose={() => setConfirming(false)}>
                    <p>{i18n.t('Rút đơn cho “{{title}}” tại {{company}}. Bạn sẽ không ứng tuyển lại tin này được.', { title: application.title, company: application.company })}</p>
                    <div className="mt-5 flex flex-wrap justify-end gap-3">
                        <Button variant="secondary" onClick={() => setConfirming(false)}>
                            {i18n.t('Giữ đơn')}
                        </Button>
                        <Button disabled={busy} onClick={() => void withdraw()}>
                            {i18n.t('Xác nhận rút đơn')}
                        </Button>
                    </div>
                </Dialog>
            )}
        </>
    );
};

export default ApplicationProgress;
