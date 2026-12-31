import * as z from 'zod/mini';
import { useRest } from '../../hooks/useRest';
import i18n from '../../i18n';
import { rest } from '../../lib/api';

const schema = z.object({ deadlines: z.boolean(), staleApplications: z.boolean() });
const OPTIONS = [
    ['deadlines', 'Nhắc trước hạn việc đã lưu'],
    ['staleApplications', 'Nhắc đơn ứng tuyển chưa xem (nhà tuyển dụng)'],
] as const;

/** NEW-125: both are on until switched off. */
const ReminderSettings = () => {
    const { data, error, reload } = useRest('/me/reminders', schema);

    const toggle = async (key: (typeof OPTIONS)[number][0]) => {
        if (!data) return;
        await rest('/me/reminders', { method: 'PUT', body: { ...data, [key]: !data[key] } });
        reload();
    };

    return (
        <section aria-label={i18n.t('Nhắc nhở')} className="rounded-card border border-line bg-surface p-5">
            <h2 className="text-2xl">{i18n.t('Nhắc nhở')}</h2>
            {error && (
                <p role="alert" className="mt-2 text-danger">
                    {error}
                </p>
            )}
            {data &&
                OPTIONS.map(([key, label]) => (
                    <label key={key} className="mt-2 flex min-h-11 items-center gap-3 font-semibold">
                        <input type="checkbox" className="size-5" checked={data[key]} onChange={() => void toggle(key)} />
                        {i18n.t(label)}
                    </label>
                ))}
        </section>
    );
};

export default ReminderSettings;
