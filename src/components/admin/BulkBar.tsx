import i18n from '../../i18n';
import { useState, type FormEvent } from 'react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { TextArea } from '../ui/Field';
import { useToast } from '../ui/Toast';
import { ConfirmDialog } from '../dashboard/kit';
import { rest } from '../../lib/api';
import type { AdminJobRow } from '../../types/rest';

interface Props {
    selected: AdminJobRow[];
    onDone: () => void;
}

/**
 * FEAT-10: the single-job routes, one after another, so every change keeps its own audit entry, rejection e-mail and version check. A posting
 * that changed meanwhile fails alone and is reported.
 */
const BulkBar = ({ selected, onDone }: Props) => {
    const toast = useToast();
    const [dialog, setDialog] = useState<'reject' | 'delete' | null>(null);
    const [busy, setBusy] = useState(false);
    const pending = selected.filter((job) => job.status === 'pending');

    const run = async (jobs: AdminJobRow[], send: (job: AdminJobRow) => Promise<{ ok: boolean }>) => {
        setBusy(true);
        let failed = 0;
        for (const job of jobs) if (!(await send(job)).ok) failed += 1;
        setBusy(false);
        setDialog(null);
        toast(failed ? i18n.t('Xong {{value}} tin, {{failed}} tin không thực hiện được', { value: jobs.length - failed, failed }) : `Xong ${jobs.length} tin`, failed ? 'error' : 'success');
        onDone();
    };

    const reject = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason');
        void run(pending, (job) => rest(`/admin/jobs/${job.id}/reject`, { method: 'POST', body: { reason: typeof reason === 'string' ? reason.trim() : '', version: job.version } }));
    };

    if (selected.length === 0) return null;

    return (
        <div role="group" aria-label={i18n.t('Thao tác hàng loạt')} className="mb-3 flex flex-wrap items-center gap-2 rounded-control bg-sunken p-3 text-sm">
            <span className="font-semibold">{i18n.t('Đã chọn {{length}}', { length: selected.length })}</span>
            <Button
                variant="soft"
                size="sm"
                className="h-11"
                disabled={busy || pending.length === 0}
                onClick={() => void run(pending, (job) => rest(`/admin/jobs/${job.id}/approve`, { method: 'POST', query: { version: job.version } }))}
            >
                {i18n.t('Duyệt {{length}} tin', { length: pending.length })}
            </Button>
            <Button variant="secondary" size="sm" className="h-11" disabled={busy || pending.length === 0} onClick={() => setDialog('reject')}>
                {i18n.t('Từ chối {{length}} tin', { length: pending.length })}
            </Button>
            <Button variant="dangerSoft" size="sm" className="h-11" disabled={busy} onClick={() => setDialog('delete')}>
                {i18n.t('Xóa {{length}} tin', { length: selected.length })}
            </Button>
            {dialog === 'reject' && (
                <Dialog title={i18n.t('Từ chối {{length}} bài đăng', { length: pending.length })} onClose={() => setDialog(null)}>
                    <form onSubmit={reject} className="flex flex-col gap-4">
                        <TextArea label={i18n.t('Lý do từ chối (gửi cho mọi nhà tuyển dụng)')} name="reason" rows={4} maxLength={500} required />
                        <Button type="submit" loading={busy}>
                            {i18n.t('Từ chối')}
                        </Button>
                    </form>
                </Dialog>
            )}
            {dialog === 'delete' && (
                <ConfirmDialog
                    title={i18n.t('Xóa {{length}} bài đăng?', { length: selected.length })}
                    confirmLabel={i18n.t('Xóa')}
                    loading={busy}
                    onClose={() => setDialog(null)}
                    onConfirm={() => void run(selected, (job) => rest(`/admin/jobs/${job.id}`, { method: 'DELETE' }))}
                >
                    {i18n.t('Hành động này không thể hoàn tác. Hồ sơ ứng tuyển vẫn được giữ lại.')}
                </ConfirmDialog>
            )}
        </div>
    );
};

export default BulkBar;
