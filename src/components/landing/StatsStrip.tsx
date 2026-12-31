import i18n from '../../i18n';
import { useEffect, useState } from 'react';
import { rest } from '../../lib/api';
import type { StatsDto } from '../../types/rest';
import * as schemas from '../../lib/apiSchemas';

const ITEMS: Array<{ key: keyof StatsDto; label: string }> = [
    {
        key: 'jobs',
        get label() {
            return i18n.t('việc làm đang tuyển');
        },
    },
    {
        key: 'companies',
        get label() {
            return i18n.t('nhà tuyển dụng');
        },
    },
    {
        key: 'candidates',
        get label() {
            return i18n.t('ứng viên đã đăng ký');
        },
    },
];

/** The site's real numbers from `GET /stats` (BUG-34). A zero or a failed request is left out: an empty "0 công ty" says nothing good and an invented figure is worse. */
const StatsStrip = () => {
    const [stats, setStats] = useState<StatsDto | null>(null);

    useEffect(() => {
        let cancelled = false;
        void rest('/stats', { schema: schemas.siteStats, auth: false }).then((result) => {
            if (!cancelled && result.ok && result.data) setStats(result.data);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const shown = stats ? ITEMS.filter((item) => stats[item.key] > 0) : [];
    if (shown.length === 0 || !stats) return null;

    return (
        <section aria-label={i18n.t('JobHot trong số liệu')} className="mx-auto max-w-wide px-5 pb-12 md:px-12">
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(0,1fr))] gap-2 sm:gap-3">
                {shown.map((item) => (
                    <div key={item.key} className="rounded-card border border-line bg-surface px-3 py-4 sm:px-6 sm:py-5">
                        <dt className="text-xs text-muted sm:text-sm">{i18n.t(item.label)}</dt>
                        <dd className="tnum font-display text-3xl sm:text-4xl font-bold leading-[1.15] tracking-[-0.02em]">{stats[item.key].toLocaleString('vi-VN')}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
};

export default StatsStrip;
