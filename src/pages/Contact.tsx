import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Mail, MapPin, Phone, Clock3, Star, CheckCircle2, type LucideIcon } from 'lucide-react';
import Button from '../components/ui/Button';
import { TextField, TextArea } from '../components/ui/Field';
import { Notice } from '../components/ui/States';
import { useToast } from '../providers/AppProviders';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { cleanQuery, cx, nfc } from '../lib/format';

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
    <div role="radiogroup" aria-label="Đánh giá website" className="flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
            <button key={star} type="button" role="radio" aria-checked={value === star} aria-label={`${star} sao — ${RATING_LABELS[star]}`} onClick={() => onChange(star)} className="flex size-11 items-center justify-center rounded-control focus-ring hover:bg-sunken">
                <Star className={cx('size-7', star <= value ? 'fill-ink text-ink' : 'text-line-strong')} aria-hidden="true" />
            </button>
        ))}
    </div>
);

const Contact = () => {
    useDocumentTitle('Liên hệ');
    const toast = useToast();
    const [form, setForm] = useState({ name: '', email: '', message: '' });
    const [errors, setErrors] = useState<Partial<Record<FormField, string>>>({});
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [sendError, setSendError] = useState('');
    const [rating, setRating] = useState(0);
    const [ratingSent, setRatingSent] = useState(false);
    const [ratingSending, setRatingSending] = useState(false);

    const set = (key: FormField) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setForm((current) => ({ ...current, [key]: event.target.value })); setErrors((current) => ({ ...current, [key]: '' })); };

    const validate = () => {
        const next: Partial<Record<FormField, string>> = {};
        if (!cleanQuery(form.name)) next.name = 'Vui lòng nhập họ và tên.';
        if (!cleanQuery(form.email)) next.email = 'Vui lòng nhập email.';
        else if (!/\S+@\S+\.\S+/.test(form.email)) next.email = 'Email không hợp lệ.';
        if (!cleanQuery(form.message)) next.message = 'Vui lòng nhập nội dung.';
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const send = async (event: FormEvent) => {
        event.preventDefault();
        setSendError('');
        if (!validate()) return;

        setSending(true);
        const result = await rest('/contact', { method: 'POST', auth: false, body: { name: cleanQuery(form.name), email: cleanQuery(form.email), message: nfc(form.message).trim() } });
        setSending(false);

        result.ok ? setSent(true) : setSendError(result.message || 'Không gửi được phản hồi. Vui lòng thử lại.');
    };

    const sendRating = async () => {
        if (!rating) return;
        setRatingSending(true);
        const result = await rest('/ratings', { method: 'POST', auth: false, body: { rating } });
        setRatingSending(false);
        result.ok ? setRatingSent(true) : toast(result.message || 'Không gửi được đánh giá.', 'error');
    };

    return (
        <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-8 md:px-12 md:pt-12">
            <h1 className="text-4xl md:text-5xl">Liên hệ với chúng tôi</h1>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-muted">Có câu hỏi hoặc góp ý? Gửi cho chúng tôi, chúng tôi sẽ phản hồi trong vòng 24 giờ làm việc.</p>

            <div className="mt-10 grid items-start gap-6 lg:grid-cols-2">
                <div className="flex flex-col gap-6">
                    <section aria-labelledby="contact-info" className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                        <h2 id="contact-info" className="mb-5 text-2xl">Thông tin liên hệ</h2>
                        <div className="flex flex-col gap-5">
                            <InfoRow icon={MapPin} label="Địa chỉ">Tòa nhà APTECH, 285 Đội Cấn, Ngọc Hà, Hà Nội</InfoRow>
                            <InfoRow icon={Mail} label="Email"><a href="mailto:jobhot@gmail.com" className={linkClass}>jobhot@gmail.com</a></InfoRow>
                            <InfoRow icon={Phone} label="Hotline"><a href="tel:0987654321" className={linkClass}>0987 654 321</a></InfoRow>
                            <InfoRow icon={Clock3} label="Giờ làm việc"><p>Thứ 2 – Thứ 6: 8:00 – 17:30</p><p>Thứ 7: 8:00 – 12:00</p></InfoRow>
                        </div>
                    </section>

                    <div className="overflow-hidden rounded-[28px] border border-line bg-surface">
                        <iframe title="Bản đồ văn phòng JobHot" src={MAPS_EMBED} width="100%" height="260" className="block border-0" allowFullScreen loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                    </div>

                    <section aria-labelledby="rating-title" className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                        <h2 id="rating-title" className="text-2xl">Đánh giá website</h2>
                        <p className="mb-3 mt-1 text-[15px] text-muted">Trải nghiệm của bạn với JobHot như thế nào?</p>
                        {ratingSent ? (
                            <Notice tone="success" icon={CheckCircle2}>Cảm ơn bạn! Bạn đã chấm {rating}/5 sao.</Notice>
                        ) : (
                            <>
                                <StarRating value={rating} onChange={setRating} />
                                <p className="mt-1 h-5 text-sm font-semibold" aria-live="polite">{RATING_LABELS[rating]}</p>
                                <Button className="mt-3" disabled={!rating} loading={ratingSending} onClick={sendRating}>Gửi đánh giá</Button>
                            </>
                        )}
                    </section>
                </div>

                <section aria-labelledby="feedback-title" className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                    <h2 id="feedback-title" className="text-2xl">Gửi phản hồi</h2>

                    {sent ? (
                        <div className="py-8">
                            <Notice tone="success" icon={CheckCircle2}>Đã gửi thành công. Chúng tôi sẽ liên hệ lại sớm nhất.</Notice>
                            <Button variant="outline" className="mt-5" onClick={() => { setSent(false); setForm({ name: '', email: '', message: '' }); }}>Gửi phản hồi khác</Button>
                        </div>
                    ) : (
                        <form onSubmit={send} noValidate className="mt-5 flex flex-col gap-5">
                            {sendError && <Notice>{sendError}</Notice>}
                            <TextField label="Họ và tên" required value={form.name} onChange={set('name')} error={errors.name} autoComplete="name" placeholder="Nguyễn Văn A" />
                            <TextField label="Email" type="email" required value={form.email} onChange={set('email')} error={errors.email} autoComplete="email" placeholder="example@email.com" />
                            <TextArea label="Nội dung" required rows={6} value={form.message} onChange={set('message')} error={errors.message} placeholder="Nhập nội dung phản hồi của bạn" />
                            <Button type="submit" size="lg" loading={sending}>{sending ? 'Đang gửi' : 'Gửi phản hồi'}</Button>
                        </form>
                    )}
                </section>
            </div>
        </div>
    );
};

export default Contact;
