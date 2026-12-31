import i18n from '../../i18n';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Download } from 'lucide-react';
import * as z from 'zod/mini';
import Button from '../ui/Button';
import { SelectField, TextArea, TextField } from '../ui/Field';
import { Notice } from '../ui/States';
import { rest, restDownload, saveBlob } from '../../lib/api';

const schema = z.object({
    open: z.boolean(),
    postingRemoved: z.boolean(),
    interview: z.nullable(
        z.object({
            startsAtUtc: z.string(),
            timeZone: z.string(),
            durationMinutes: z.int(),
            details: z.string(),
            status: z.enum(['proposed', 'confirmed', 'declined']),
            revision: z.int(),
        }),
    ),
});
type View = z.infer<typeof schema>;

const LABELS = {
    get proposed() {
        return i18n.t('Chờ ứng viên xác nhận');
    },
    get confirmed() {
        return i18n.t('Đã xác nhận');
    },
    get declined() {
        return i18n.t('Ứng viên đã từ chối');
    },
};
const viewerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = () => [...new Set(['Asia/Ho_Chi_Minh', viewerZone(), ...Intl.supportedValuesOf('timeZone'), 'UTC'])];
const inZone = (iso: string, timeZone: string) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeStyle: 'short', timeZone }).format(new Date(iso));

/** "yyyy-MM-ddTHH:mm" on the clock of `timeZone`, the shape the API and `datetime-local` use. */
export const wallTime = (iso: string, timeZone: string) =>
    new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso)).replace(' ', 'T');

/** NEW-167. Fetched only when opened, so joining details are not pulled into every list. */
const InterviewPanel = ({ applicationId, party }: { applicationId: number; party: 'employer' | 'seeker' }) => {
    const [view, setView] = useState<View | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState(false);
    const path = `/interviews/${applicationId}`;

    const [upcoming, setUpcoming] = useState(false);

    const load = useCallback(
        () =>
            rest(path, { schema }).then((result) => {
                if (!result.ok || !result.data) return setError(result.message || i18n.t('Không tải được lịch phỏng vấn.'));
                setView(result.data);
                setUpcoming(!!result.data.interview && new Date(result.data.interview.startsAtUtc).getTime() > Date.now());
            }),
        [path],
    );

    useEffect(() => {
        void load();
    }, [load]);

    const send = async (method: 'PUT' | 'POST', url: string, body: object) => {
        setBusy(true);
        setError('');
        const result = await rest(url, { method, body });
        if (result.ok) setEditing(false);
        else setError(result.message || i18n.t('Không lưu được. Hãy thử lại.'));
        // Reload either way: after a conflict the screen must show the time that is current now.
        await load();
        setBusy(false);
    };

    const download = async () => {
        const result = await restDownload(`${path}/calendar`);
        if (!result.ok || !result.blob) return setError(result.message || i18n.t('Không tải được tệp lịch.'));
        saveBlob(result.blob, result.fileName || `phong-van-${applicationId}.ics`);
    };

    if (!view) {
        return error ? (
            <div className="mt-3">
                <Notice>{error}</Notice>
                <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2 h-11"
                    onClick={() => {
                        setError('');
                        void load();
                    }}
                >
                    {i18n.t('Thử lại')}
                </Button>
            </div>
        ) : (
            <p className="mt-3 text-sm text-muted" role="status">
                {i18n.t('Đang tải lịch phỏng vấn…')}
            </p>
        );
    }

    const item = view.interview;

    const propose = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const field = (name: string) => {
            const value = data.get(name);
            return typeof value === 'string' ? value : '';
        };
        void send('PUT', path, {
            localStart: field('start'),
            timeZone: field('zone'),
            durationMinutes: Number(field('duration')),
            details: field('details'),
            revision: item?.revision ?? 0,
        });
    };

    return (
        <section aria-label={i18n.t('Lịch phỏng vấn')} className="mt-3 rounded-control bg-sunken p-4 text-sm">
            <h3 className="flex items-center gap-2 font-sans text-sm font-bold tracking-normal">
                <CalendarDays className="size-4" aria-hidden="true" />
                {i18n.t('Lịch phỏng vấn')}
            </h3>
            {item ? (
                <div className="mt-2 space-y-1">
                    <p className="font-semibold">
                        {inZone(item.startsAtUtc, item.timeZone)} ({item.timeZone})
                    </p>
                    {item.timeZone !== viewerZone() && (
                        <p>
                            {i18n.t('Giờ của bạn:')} {inZone(item.startsAtUtc, viewerZone())} ({viewerZone()})
                        </p>
                    )}
                    <p>{i18n.t('{{durationMinutes}} phút · {{value}}', { durationMinutes: item.durationMinutes, value: LABELS[item.status] })}</p>
                    {item.details && <p className="whitespace-pre-wrap break-words">{item.details}</p>}
                </div>
            ) : (
                <p className="mt-2 text-muted">{i18n.t('Chưa có lịch được đề xuất.')}</p>
            )}
            {!view.open && <p className="mt-2 text-muted">{view.postingRemoved ? i18n.t('Tin tuyển dụng đã bị gỡ. Lịch chỉ còn để xem lại.') : i18n.t('Đơn không còn ở giai đoạn phỏng vấn.')}</p>}
            {error && <Notice className="mt-3">{error}</Notice>}

            {view.open && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {party === 'seeker' && item && upcoming && item.status === 'proposed' && (
                        <Button size="sm" className="h-11" loading={busy} onClick={() => void send('POST', `${path}/response`, { revision: item.revision, accept: true })}>
                            {i18n.t('Xác nhận')}
                        </Button>
                    )}
                    {party === 'seeker' && item && upcoming && item.status !== 'declined' && (
                        <Button variant="secondary" size="sm" className="h-11" disabled={busy} onClick={() => void send('POST', `${path}/response`, { revision: item.revision, accept: false })}>
                            {i18n.t('Từ chối')}
                        </Button>
                    )}
                    {item?.status === 'confirmed' && (
                        <Button variant="secondary" size="sm" className="h-11" onClick={() => void download()}>
                            <Download className="size-4" aria-hidden="true" />
                            {i18n.t('Tải tệp lịch (.ics)')}
                        </Button>
                    )}
                    {party === 'employer' && !editing && (
                        <Button variant="secondary" size="sm" className="h-11" onClick={() => setEditing(true)}>
                            {item ? i18n.t('Đổi lịch') : i18n.t('Đề xuất lịch')}
                        </Button>
                    )}
                </div>
            )}

            {view.open && party === 'employer' && editing && (
                <form onSubmit={propose} className="mt-3 grid gap-3">
                    <TextField label={i18n.t('Ngày và giờ')} name="start" type="datetime-local" required defaultValue={item ? wallTime(item.startsAtUtc, item.timeZone) : ''} />
                    <SelectField label={i18n.t('Múi giờ')} name="zone" required defaultValue={item?.timeZone ?? 'Asia/Ho_Chi_Minh'}>
                        {[...new Set([...(item ? [item.timeZone] : []), ...zones()])].map((zone) => (
                            <option key={zone} value={zone}>
                                {zone}
                            </option>
                        ))}
                    </SelectField>
                    <TextField label={i18n.t('Thời lượng (phút)')} name="duration" type="number" min={15} max={480} required defaultValue={item?.durationMinutes ?? 60} />
                    <TextArea
                        label={i18n.t('Địa điểm hoặc cách tham gia')}
                        name="details"
                        maxLength={1000}
                        rows={3}
                        defaultValue={item?.details ?? ''}
                        hint={i18n.t('Chỉ bạn và ứng viên này xem được.')}
                    />
                    <div className="flex flex-wrap gap-2">
                        <Button type="submit" size="sm" className="h-11" loading={busy}>
                            {i18n.t('Gửi đề xuất')}
                        </Button>
                        <Button variant="secondary" size="sm" className="h-11" onClick={() => setEditing(false)}>
                            {i18n.t('Huỷ')}
                        </Button>
                    </div>
                </form>
            )}
        </section>
    );
};

/** A closed disclosure, so a list of applications makes no request until the person asks. */
export const InterviewDisclosure = (props: { applicationId: number; party: 'employer' | 'seeker' }) => {
    const [open, setOpen] = useState(false);
    return (
        <div className="mt-3">
            <Button variant="secondary" size="sm" className="h-11" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
                <CalendarDays className="size-4" aria-hidden="true" />
                {i18n.t('Lịch phỏng vấn')}
            </Button>
            {open && <InterviewPanel {...props} />}
        </div>
    );
};

export default InterviewPanel;
