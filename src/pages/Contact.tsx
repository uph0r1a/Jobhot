import i18n from '../i18n';
import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Mail, MapPin, Phone, Clock3, Star, CheckCircle2, type LucideIcon } from 'lucide-react';
import Button from '../components/ui/Button';
import { TextField, TextArea } from '../components/ui/Field';
import { Notice } from '../components/ui/States';
import { useToast } from '../components/ui/Toast';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { contactSchema, type ContactValues } from '../lib/formSchemas';
import { fieldErrors } from '../lib/zod';
import { cleanQuery, cx, nfc } from '../lib/format';
import { forgetRating, readRating, saveRating, startRating } from '../lib/ratingSubmission';
import type { ContactBody, RatingBody } from '../lib/api.generated';

const MAPS_EMBED = 'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3723.924408763377!2d105.8164289759182!3d21.035710387538565!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3135ab0d6e603741%3A0x208a848932ac2109!2sAptech%20Computer%20Education!5e0!3m2!1sen!2s!4v1779798969515!5m2!1sen!2s';
type FormField = 'name' | 'email' | 'message';

const RATING_LABELS = ['', 'Tệ', 'Không tốt', 'Bình thường', 'Tốt', 'Tuyệt vời'];

const InfoRow = ({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) => (
    <div className="flex gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sunken"><Icon className="size-5" aria-hidden="true" /></span>
        <div>
            <p className="text-sm font-bold">{label}</p>
            <div className="text-[15px] leading-relaxed text-muted">{children}</div>
        </div>
    </div>
);

const linkClass = 'inline-flex min-h-11 items-center rounded-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring';

const StarRating = ({ value, onChange }: { value: number; onChange: (value: number) => void }) => (
    <div role="radiogroup" aria-label={i18n.t('Đánh giá website')} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
            <button key={star} type="button" role="radio" aria-checked={value === star} aria-label={`${i18n.t('{{v0}} sao', { v0: star })} — ${i18n.t(RATING_LABELS[star] ?? '')}`} onClick={() => onChange(star)} className="flex size-11 items-center justify-center rounded-control focus-ring hover:bg-sunken">
                <Star className={cx('size-7', star <= value ? 'fill-ink text-ink' : 'text-line-strong')} aria-hidden="true" />
            </button>
        ))}
    </div>
);

const Contact = () => {
    useDocumentTitle(i18n.t('Liên hệ'));
    const toast = useToast();
    const [form, setForm] = useState<ContactValues>({ name: '', email: '', message: '' });
    const [errors, setErrors] = useState<Partial<Record<FormField, string>>>({});
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [sendError, setSendError] = useState('');
    // BUG-36: a rating given here in the last day is shown as given; sending again replaces it.
    const [submission, setSubmission] = useState(() => readRating());
    const [rating, setRating] = useState(() => submission?.rating ?? 0);
    const [comment, setComment] = useState('');
    const [ratingSent, setRatingSent] = useState(() => Boolean(submission?.rating));
    const [ratingSending, setRatingSending] = useState(false);

    const set = (key: FormField) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setForm((current) => ({ ...current, [key]: event.target.value })); setErrors((current) => ({ ...current, [key]: '' })); };

    const validate = () => {
        const next = fieldErrors(contactSchema, form);
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const send = async (event: FormEvent) => {
        event.preventDefault();
        setSendError('');
        if (!validate()) return;

        setSending(true);
        const result = await rest('/contact', { method: 'POST', auth: false, body: { name: cleanQuery(form.name), email: cleanQuery(form.email), message: nfc(form.message).trim() } satisfies ContactBody });
        setSending(false);

        result.ok ? setSent(true) : setSendError(result.message || i18n.t('Không gửi được phản hồi. Vui lòng thử lại.'));
    };

    const sendRating = async () => {
        if (!rating || ratingSending) return;
        setRatingSending(true);
        // Kept before sending, so a retry after a lost response is the same vote.
        const current = submission && readRating() ? submission : startRating();
        setSubmission(current);
        saveRating(current);
        const text = nfc(comment).trim();
        const result = await rest('/ratings', { method: 'POST', auth: false, body: { rating, submissionId: current.id, ...(text ? { comment: text } : {}) } satisfies RatingBody });
        setRatingSending(false);
        if (result.ok) {
            const accepted = { ...current, rating };
            setSubmission(accepted);
            saveRating(accepted);
            setRatingSent(true);
            return;
        }
        // The server's day is over although ours was not (a clock that runs behind): the next send is a new vote.
        if (result.status === 409) {
            setSubmission(null);
            forgetRating();
        }
        toast(result.message || i18n.t('Không gửi được đánh giá.'), 'error');
    };

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-8 md:pt-12">
            <h1 className="text-4xl md:text-5xl">{i18n.t('Liên hệ với chúng tôi')}</h1>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-muted">{i18n.t('Có câu hỏi hoặc góp ý? Gửi cho chúng tôi, chúng tôi sẽ phản hồi trong vòng 24 giờ làm việc.')}</p>

            <div className="mt-10 grid items-start gap-6 lg:grid-cols-2">
                <div className="flex flex-col gap-6">
                    <section aria-labelledby="contact-info" className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                        <h2 id="contact-info" className="mb-5 text-2xl">{i18n.t('Thông tin liên hệ')}</h2>
                        <div className="flex flex-col gap-5">
                            <InfoRow icon={MapPin} label={i18n.t('Địa chỉ')}>{i18n.t('Tòa nhà APTECH, 285 Đội Cấn, Ngọc Hà, Hà Nội')}</InfoRow>
                            <InfoRow icon={Mail} label="Email"><a href="mailto:jobhot@gmail.com" className={linkClass}>jobhot@gmail.com</a></InfoRow>
                            <InfoRow icon={Phone} label="Hotline"><a href="tel:0987654321" className={linkClass}>0987 654 321</a></InfoRow>
                            <InfoRow icon={Clock3} label={i18n.t('Giờ làm việc')}><p>{i18n.t('Thứ 2 – Thứ 6: 8:00 – 17:30')}</p><p>{i18n.t('Thứ 7: 8:00 – 12:00')}</p></InfoRow>
                        </div>
                    </section>

                    <div className="overflow-hidden rounded-[28px] border border-line bg-surface">
                        <iframe title={i18n.t('Bản đồ văn phòng JobHot')} src={MAPS_EMBED} width="100%" height="260" className="block border-0" allowFullScreen loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                    </div>

                    <section aria-labelledby="rating-title" className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                        <h2 id="rating-title" className="text-2xl">{i18n.t('Đánh giá website')}</h2>
                        <p className="mb-3 mt-1 text-[15px] text-muted">{i18n.t('Trải nghiệm của bạn với JobHot như thế nào?')}</p>
                        {ratingSent ? (
                            <>
                                <Notice tone="success" icon={CheckCircle2}>{i18n.t('Cảm ơn bạn! Bạn đã chấm')}{' '}{rating}/5 sao.</Notice>
                                <Button variant="secondary" className="mt-3" onClick={() => setRatingSent(false)}>{i18n.t('Sửa đánh giá')}</Button>
                            </>
                        ) : (
                            <>
                                {Boolean(submission?.rating) && (
                                    <p className="mb-2 text-sm text-muted">{i18n.t('Gửi lại sẽ thay đánh giá trước của bạn, kể cả nhận xét.')}</p>
                                )}
                                <StarRating value={rating} onChange={setRating} />
                                <p className="mt-1 h-5 text-sm font-semibold" aria-live="polite">{rating ? i18n.t(RATING_LABELS[rating] ?? '') : ''}</p>
                                <label htmlFor="rating-comment" className="mt-3 block text-sm font-bold">
                                    {i18n.t('Nhận xét')}{' '}<span className="font-normal text-muted">{i18n.t('(không bắt buộc)')}</span>
                                </label>
                                <p id="rating-comment-note" className="mb-1.5 text-xs text-muted">
                                    {i18n.t('Nhận xét có thể được JobHot đăng công khai, không kèm tên của bạn. Đừng ghi thông tin cá nhân.')}
                                </p>
                                <textarea
                                    id="rating-comment"
                                    aria-describedby="rating-comment-note"
                                    value={comment}
                                    onChange={(event) => setComment(event.target.value)}
                                    maxLength={1000}
                                    rows={3}
                                    className="w-full rounded-control border border-line-strong bg-surface px-4 py-3 text-base focus-ring"
                                />
                                <Button className="mt-3" disabled={!rating} loading={ratingSending} onClick={sendRating}>{i18n.t('Gửi đánh giá')}</Button>
                            </>
                        )}
                    </section>
                </div>

                <section aria-labelledby="feedback-title" className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                    <h2 id="feedback-title" className="text-2xl">{i18n.t('Gửi phản hồi')}</h2>

                    {sent ? (
                        <div className="py-8">
                            <Notice tone="success" icon={CheckCircle2}>{i18n.t('Đã gửi thành công. Chúng tôi sẽ liên hệ lại sớm nhất.')}</Notice>
                            <Button variant="secondary" className="mt-5" onClick={() => { setSent(false); setForm({ name: '', email: '', message: '' }); }}>{i18n.t('Gửi phản hồi khác')}</Button>
                        </div>
                    ) : (
                        <form onSubmit={send} noValidate className="mt-5 flex flex-col gap-5">
                            {sendError && <Notice>{sendError}</Notice>}
                            <TextField label={i18n.t('Họ và tên')} required value={form.name} onChange={set('name')} error={errors.name} autoComplete="name" placeholder={i18n.t('Nguyễn Văn A')} />
                            <TextField label="Email" type="email" required value={form.email} onChange={set('email')} error={errors.email} autoComplete="email" placeholder="example@email.com" />
                            <TextArea label={i18n.t('Nội dung')} required rows={6} value={form.message} onChange={set('message')} error={errors.message} placeholder={i18n.t('Nhập nội dung phản hồi của bạn')} />
                            <Button type="submit" size="lg" loading={sending}>{sending ? i18n.t('Đang gửi') : i18n.t('Gửi phản hồi')}</Button>
                        </form>
                    )}
                </section>
            </div>
        </div>
    );
};

export default Contact;
