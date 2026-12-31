import i18n from '../../i18n';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import * as schemas from '../../lib/apiSchemas';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { TextArea } from '../ui/Field';
import { Notice } from '../ui/States';

// FEAT-04: which CV goes with the application (the one on file, or a new upload), an optional cover letter, then a confirmation.

const MAX_CV = 5 * 1024 * 1024;

interface ApplyDialogProps {
    jobId: number;
    title: string;
    requiresCv: boolean;
    onClose: () => void;
    onApplied: (summary: string) => void;
}

const ApplyDialog = ({ jobId, title, requiresCv, onClose, onApplied }: ApplyDialogProps) => {
    const profile = useRest('/me/profile', schemas.profile);
    const [uploaded, setUploaded] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [letter, setLetter] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');

    const onFile = uploaded || profile.data?.cvName || '';
    // Unknown while loading or after a failed load: the server still enforces the rule.
    const missing = requiresCv && !!profile.data && !onFile && !file;

    const pick = (event: ChangeEvent<HTMLInputElement>) => {
        const next = event.target.files?.[0] ?? null;
        const bad = next && (!/\.(pdf|docx?)$/i.test(next.name) ? i18n.t('Chỉ nhận tệp PDF, DOC hoặc DOCX.') : next.size > MAX_CV ? i18n.t('Tệp CV tối đa 5 MB.') : '');
        setProblem(bad || '');
        setFile(bad ? null : next);
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setProblem('');

        let cv = onFile;
        if (file) {
            const body = new FormData();
            body.append('file', file);
            const sent = await rest('/me/cv', { method: 'PUT', body, schema: schemas.profile });
            if (!sent.ok) {
                setBusy(false);
                return setProblem(sent.message || i18n.t('Không tải được CV lên.'));
            }
            cv = sent.data?.cvName || file.name;
            setUploaded(cv);
            setFile(null);
        }

        const result = await rest(`/jobs/${jobId}/applications`, { method: 'POST', body: { coverLetter: letter.trim() || null } });
        setBusy(false);
        if (!result.ok) return setProblem(result.message || i18n.t('Ứng tuyển thất bại. Vui lòng thử lại.'));
        onApplied(i18n.t('Đã gửi đơn cho “{{v0}}” {{v1}}{{v2}}.', { v0: title, v1: cv ? `kèm CV ${cv}` : 'không kèm CV', v2: letter.trim() ? ' và thư giới thiệu' : '' }));
    };

    return (
        <Dialog onClose={onClose} title={i18n.t('Ứng tuyển')} description={title}>
            <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
                <div>
                    <p className="text-sm">{profile.loading ? i18n.t('Đang tải hồ sơ…') : onFile ? i18n.t('CV hiện có: {{v0}}', { v0: onFile }) : i18n.t('Bạn chưa có CV trong hồ sơ.')}</p>
                    <label className="mt-2 block text-sm font-semibold" htmlFor="apply-cv">
                        {onFile ? i18n.t('Dùng CV khác (thay CV trong hồ sơ)') : i18n.t('Tải CV lên')}
                    </label>
                    <input id="apply-cv" type="file" accept=".pdf,.doc,.docx" onChange={pick} className="mt-1 block min-h-11 w-full text-sm" />
                </div>
                <TextArea label={i18n.t('Thư giới thiệu')} optional name="coverLetter" rows={5} maxLength={2000} value={letter} onChange={(event) => setLetter(event.target.value)} />
                {missing && <Notice>{i18n.t('Tin này yêu cầu CV. Hãy tải CV lên để ứng tuyển.')}</Notice>}
                {problem && <Notice>{problem}</Notice>}
                <Button type="submit" size="lg" loading={busy} disabled={missing || profile.loading}>
                    {i18n.t('Gửi đơn ứng tuyển')}
                </Button>
            </form>
        </Dialog>
    );
};

export default ApplyDialog;
