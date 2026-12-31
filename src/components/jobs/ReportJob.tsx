import i18n from '../../i18n';
import { useState, type FormEvent } from 'react';
import { Flag } from 'lucide-react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { TextArea } from '../ui/Field';
import { Notice } from '../ui/States';
import { useLoginPrompt } from '../../providers/AppProviders';
import { rest } from '../../lib/api';

/** FEAT-10: flag a posting for the administrators. */
const ReportJob = ({ jobId }: { jobId: number | string }) => {
    const requireLogin = useLoginPrompt();
    const [open, setOpen] = useState(false);
    const [state, setState] = useState<'ready' | 'busy' | 'sent'>('ready');
    const [error, setError] = useState('');

    const send = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason');
        setState('busy');
        setError('');
        const result = await rest(`/jobs/${jobId}/report`, { method: 'POST', body: { reason: typeof reason === 'string' ? reason : '' } });
        setState(result.ok ? 'sent' : 'ready');
        if (result.ok) setOpen(false);
        else setError(result.message || i18n.t('Không gửi được báo cáo. Hãy thử lại.'));
    };

    if (state === 'sent')
        return (
            <p role="status" className="text-sm text-muted">
                {i18n.t('Đã gửi báo cáo. Cảm ơn bạn.')}
            </p>
        );

    return (
        <div data-no-print>
            <Button variant="ghost" size="sm" className="h-11" onClick={() => requireLogin(i18n.t('để báo cáo tin')) && setOpen(true)}>
                <Flag className="size-4" aria-hidden="true" />
                {i18n.t('Báo cáo tin này')}
            </Button>
            {open && (
                <Dialog title={i18n.t('Báo cáo tin tuyển dụng')} onClose={() => setOpen(false)}>
                    <form onSubmit={(event) => void send(event)} className="flex flex-col gap-4">
                        <TextArea label={i18n.t('Tin này có vấn đề gì?')} name="reason" rows={4} maxLength={500} required />
                        {error && <Notice>{error}</Notice>}
                        <Button type="submit" loading={state === 'busy'}>
                            {i18n.t('Gửi báo cáo')}
                        </Button>
                    </form>
                </Dialog>
            )}
        </div>
    );
};

export default ReportJob;
