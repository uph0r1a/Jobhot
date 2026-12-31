import * as z from 'zod/mini';
import { useRest } from '../../hooks/useRest';
import i18n from '../../i18n';
import { rest } from '../../lib/api';

const schema = z.object({ open: z.boolean() });

/** FEAT-14: off until the seeker turns it on. */
const OpenToWork = () => {
    const { data, reload } = useRest('/me/open-to-work', schema);
    if (!data) return null;

    const toggle = async () => {
        await rest('/me/open-to-work', { method: 'PUT', body: { open: !data.open } });
        reload();
    };

    return (
        <section aria-label={i18n.t('Đang tìm việc')} className="rounded-card border border-line bg-surface p-5">
            <label className="flex min-h-11 items-center gap-3 font-bold">
                <input type="checkbox" className="size-5" checked={data.open} onChange={() => void toggle()} />
                {i18n.t('Cho nhà tuyển dụng đã xác minh tìm thấy tôi')}
            </label>
            <p className="mt-1 text-sm text-muted">{i18n.t('Họ thấy tên, vị trí, kinh nghiệm, ngành, địa chỉ và kỹ năng. Không thấy email, số điện thoại hay CV.')}</p>
        </section>
    );
};

export default OpenToWork;
