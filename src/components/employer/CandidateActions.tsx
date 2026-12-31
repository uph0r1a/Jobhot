import i18n from '../../i18n';
import { useState } from 'react';
import Button from '../ui/Button';
import { TextField, TextArea } from '../ui/Field';
import { Notice } from '../ui/States';
import { useToast } from '../ui/Toast';
import { rest } from '../../lib/api';
import type { ApplicationNoteBody, CandidateEmailBody } from '../../lib/api.generated';
import type { Applicant } from '../../types/rest';

/** FEAT-02: the employer's private note and a message to the candidate. */
const CandidateActions = ({ candidate, onSaved }: { candidate: Applicant; onSaved?: () => void }) => {
    const toast = useToast();
    const [note, setNote] = useState(candidate.note ?? '');
    const [subject, setSubject] = useState(i18n.t('Về đơn ứng tuyển: {{jobTitle}}', { jobTitle: candidate.jobTitle }).slice(0, 150));
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState<'note' | 'email' | null>(null);
    const [error, setError] = useState('');

    const saveNote = async () => {
        setError('');
        setBusy('note');
        const result = await rest(`/employer/applications/${candidate.applicationId}/note`, { method: 'PUT', body: { note } satisfies ApplicationNoteBody });
        setBusy(null);

        if (!result.ok) return setError(result.message || i18n.t('Không lưu được ghi chú.'));
        toast(i18n.t('Đã lưu ghi chú'));
        onSaved?.();
    };

    const send = async () => {
        if (!subject.trim() || !message.trim()) return setError(i18n.t('Hãy nhập tiêu đề và nội dung thư.'));
        setError('');
        setBusy('email');
        const result = await rest(`/employer/applications/${candidate.applicationId}/email`, { method: 'POST', body: { subject, message } satisfies CandidateEmailBody });
        setBusy(null);

        if (!result.ok) return setError(result.message || i18n.t('Chưa gửi được thư.'));
        setMessage('');
        toast(i18n.t('Thư đã được xếp hàng gửi'));
    };

    return (
        <div className="mt-6 space-y-6">
            {error && <Notice>{error}</Notice>}
            <section className="space-y-2">
                <TextArea label={i18n.t('Ghi chú riêng (ứng viên không thấy)')} value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={3} />
                <Button variant="secondary" size="sm" className="h-11" loading={busy === 'note'} disabled={busy !== null} onClick={() => void saveNote()}>
                    {i18n.t('Lưu ghi chú')}
                </Button>
            </section>
            {candidate.status !== 'withdrawn' && (
                <section className="space-y-2">
                    <TextField label={i18n.t('Tiêu đề thư')} value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={150} />
                    <TextArea label={i18n.t('Nội dung thư (ứng viên trả lời sẽ đến email của bạn)')} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={5000} rows={5} />
                    <Button size="sm" className="h-11" loading={busy === 'email'} disabled={busy !== null} onClick={() => void send()}>
                        {i18n.t('Gửi email')}
                    </Button>
                </section>
            )}
        </div>
    );
};

export default CandidateActions;
