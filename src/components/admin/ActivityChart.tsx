import i18n from '../../i18n';
import { Panel } from '../dashboard/kit';
import { ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import * as schemas from '../../lib/apiSchemas';

const SERIES = [
    {
        key: 'users',
        get label() {
            return i18n.t('Người dùng mới');
        },
        fill: 'fill-ember',
        swatch: 'bg-ember',
    },
    {
        key: 'jobs',
        get label() {
            return i18n.t('Tin đăng mới');
        },
        fill: 'fill-ink',
        swatch: 'bg-ink',
    },
    {
        key: 'applications',
        get label() {
            return i18n.t('Lượt ứng tuyển');
        },
        fill: 'fill-muted',
        swatch: 'bg-muted',
    },
] as const;

const monthLabel = (month: string) => month.split('-').reverse().join('/');

/** UI-13: the last six months as grouped bars. The picture is hidden from screen readers, which get the same numbers as a table. */
const ActivityChart = () => {
    const activity = useRest('/admin/analytics', schemas.adminAnalytics);
    const months = activity.data?.months ?? [];
    const max = Math.max(1, ...months.flatMap((m) => SERIES.map((s) => m[s.key])));

    return (
        <Panel title={i18n.t('Hoạt động 6 tháng gần nhất')}>
            {activity.error && !activity.data ? (
                <ErrorState message={activity.error} onRetry={activity.reload} />
            ) : !activity.data ? (
                <Skeleton className="h-48" />
            ) : (
                <>
                    <ul className="mb-3 flex flex-wrap gap-4 text-xs text-muted">
                        {SERIES.map((s) => (
                            <li key={s.key} className="flex items-center gap-1.5">
                                <span className={`size-3 rounded-sm ${s.swatch}`} aria-hidden="true" />
                                {s.label}
                            </li>
                        ))}
                    </ul>
                    <div className="flex items-end gap-2" aria-hidden="true">
                        {months.map((m) => (
                            <div key={m.month} className="min-w-0 flex-1 text-center">
                                <svg viewBox="0 0 30 100" preserveAspectRatio="none" className="h-40 w-full">
                                    {SERIES.map((s, i) => (
                                        <rect key={s.key} className={s.fill} x={i * 10 + 1} width="8" y={100 - (m[s.key] / max) * 100} height={(m[s.key] / max) * 100} />
                                    ))}
                                </svg>
                                <span className="tnum text-xs text-muted">{monthLabel(m.month)}</span>
                            </div>
                        ))}
                    </div>
                    {/* The wrapper is what hides it: a table ignores the 1px width of sr-only and made a phone scroll sideways. */}
                    <div className="sr-only">
                        <table>
                            <caption>{i18n.t('Hoạt động theo tháng')}</caption>
                            <thead>
                                <tr>
                                    <th scope="col">{i18n.t('Tháng')}</th>
                                    {SERIES.map((s) => (
                                        <th key={s.key} scope="col">
                                            {s.label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {months.map((m) => (
                                    <tr key={m.month}>
                                        <th scope="row">{monthLabel(m.month)}</th>
                                        {SERIES.map((s) => (
                                            <td key={s.key}>{m[s.key]}</td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </Panel>
    );
};

export default ActivityChart;
