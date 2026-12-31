import { useState, type FormEvent } from 'react';
import * as z from 'zod/mini';
import Button from '../ui/Button';
import { TextField } from '../ui/Field';
import { useRest } from '../../hooks/useRest';
import i18n from '../../i18n';
import { rest } from '../../lib/api';

const text = z.nullish(z.string());
const schema = z.array(z.object({ id: z.number(), name: z.string(), position: text, experience: text, industry: text, location: text, skills: text }));
const FIELDS = [
    ['q', 'Vị trí hoặc kỹ năng'],
    ['industry', 'Ngành nghề'],
    ['experience', 'Kinh nghiệm'],
    ['location', 'Địa chỉ'],
] as const;

/** FEAT-14: people who opted in. The message goes out through JobHot; their address stays hidden. */
const SeekerSearch = () => {
    const [draft, setDraft] = useState<Record<string, string>>({});
    const [query, setQuery] = useState<Record<string, string>>({});
    const [to, setTo] = useState<number | null>(null);
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState('');
    const { data, error } = useRest('/employer/seekers', schema, query);

    const search = (event: FormEvent) => {
        event.preventDefault();
        setQuery(Object.fromEntries(Object.entries(draft).filter(([, value]) => value.trim())));
    };

    const send = async () => {
        const result = await rest(`/employer/seekers/${to}/contact`, { method: 'POST', body: { message } });
        setStatus(result.ok ? i18n.t('Đã gửi lời nhắn.') : result.message || i18n.t('Không gửi được.'));
        if (result.ok) setTo(null);
    };

    return (
        <section aria-label={i18n.t('Tìm ứng viên')}>
            <form onSubmit={search} className="grid gap-3 sm:grid-cols-2">
                {FIELDS.map(([key, label]) => (
                    <TextField key={key} label={i18n.t(label)} value={draft[key] ?? ''} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
                ))}
                <Button type="submit">{i18n.t('Tìm')}</Button>
            </form>
            <p role="status" className="mt-3 font-semibold">
                {status}
            </p>
            {error && (
                <p role="alert" className="text-danger">
                    {error}
                </p>
            )}
            {data?.length === 0 && <p className="text-muted">{i18n.t('Chưa có ứng viên phù hợp.')}</p>}
            <ul className="mt-3 flex flex-col gap-2">
                {data?.map((person) => (
                    <li key={person.id} className="break-words rounded-card border border-line bg-surface p-4">
                        <p className="font-bold">{person.name}</p>
                        <p className="text-sm text-muted">{[person.position, person.experience, person.industry, person.location, person.skills].filter(Boolean).join(' · ')}</p>
                        {to === person.id ? (
                            <div className="mt-2 flex flex-col gap-2">
                                <label className="flex flex-col gap-1 font-semibold">
                                    {i18n.t('Lời nhắn (ít nhất 20 ký tự)')}
                                    <textarea
                                        className="min-h-28 rounded-control border border-line-strong bg-surface p-3 focus-ring"
                                        value={message}
                                        onChange={(event) => setMessage(event.target.value)}
                                        maxLength={2000}
                                    />
                                </label>
                                <Button onClick={() => void send()}>{i18n.t('Gửi')}</Button>
                            </div>
                        ) : (
                            <Button
                                variant="secondary"
                                size="sm"
                                className="mt-2 min-h-11"
                                onClick={() => {
                                    setTo(person.id);
                                    setMessage('');
                                    setStatus('');
                                }}
                            >
                                {i18n.t('Liên hệ')}
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
};

export default SeekerSearch;
