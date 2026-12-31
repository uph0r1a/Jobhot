import i18n from '../../i18n';
import { useEffect, useState } from 'react';
import { disablePush, enablePush, readPushState, type PushState } from '../../lib/push';
import Button from '../ui/Button';

/** NEW-225: the opt-in for status notifications. Hidden where it cannot work. */
const PushToggle = () => {
    const [state, setState] = useState<PushState>({ status: 'unavailable' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let live = true;
        readPushState().then(
            (next) => void (live && setState(next)),
            () => {},
        );
        return () => void (live = false);
    }, []);

    if (state.status === 'unavailable') return null;

    const toggle = async (current: { status: 'off' | 'on'; key: string }) => {
        setBusy(true);
        setError('');
        try {
            const problem = current.status === 'on' ? (await disablePush(), null) : await enablePush(current.key);
            if (problem) setError(problem);
            else setState({ status: current.status === 'on' ? 'off' : 'on', key: current.key });
        } catch {
            setError(i18n.t('Không thực hiện được. Hãy thử lại.'));
        }
        setBusy(false);
    };

    return (
        <section aria-label={i18n.t('Thông báo')} className="mt-6 flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4">
            <p className="text-sm text-muted">
                {state.status === 'blocked'
                    ? i18n.t('Thông báo đang bị chặn. Bạn có thể cho phép lại trong cài đặt của trình duyệt.')
                    : state.status === 'on'
                      ? i18n.t('Thiết bị này sẽ nhận thông báo khi trạng thái đơn thay đổi.')
                      : i18n.t('Nhận thông báo trên thiết bị này khi trạng thái đơn thay đổi.')}
            </p>
            {state.status !== 'blocked' && (
                <Button variant="secondary" disabled={busy} onClick={() => void toggle(state)}>
                    {state.status === 'on' ? i18n.t('Tắt thông báo') : i18n.t('Bật thông báo')}
                </Button>
            )}
            {error && (
                <p role="alert" className="w-full text-sm text-danger">
                    {error}
                </p>
            )}
        </section>
    );
};

export default PushToggle;
