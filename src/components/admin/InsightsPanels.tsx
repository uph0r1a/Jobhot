import i18n from '../../i18n';
import * as z from 'zod/mini';
import { Panel } from '../dashboard/kit';
import { ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';

const insights = z.object({
    applicationsPerDay: z.array(z.object({ day: z.string(), count: z.int() })),
    topCategories: z.array(z.object({ name: z.string(), jobs: z.int() })),
});

const shortDay = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;

/** FEAT-10: applications per day (30 days) and the categories with most postings. The bars are decoration; the tables carry the numbers. */
const InsightsPanels = () => {
    const data = useRest('/admin/insights', insights);
    const days = data.data?.applicationsPerDay ?? [];
    const max = Math.max(1, ...days.map((d) => d.count));

    if (data.error && !data.data) return <ErrorState message={data.error} onRetry={data.reload} />;
    if (!data.data) return <Skeleton className="h-48" />;

    return (
        <div className="grid gap-4 xl:grid-cols-2">
            <Panel title={i18n.t('Ứng tuyển theo ngày (30 ngày)')}>
                <svg viewBox={`0 0 ${days.length * 10} 100`} preserveAspectRatio="none" className="h-32 w-full" aria-hidden="true">
                    {days.map((d, i) => (
                        <rect key={d.day} className="fill-ember" x={i * 10 + 1} width="8" y={100 - (d.count / max) * 100} height={(d.count / max) * 100} />
                    ))}
                </svg>
                <p className="tnum mt-2 text-sm text-muted">
                    {i18n.t('Tổng')} {days.reduce((sum, d) => sum + d.count, 0)} {i18n.t('hồ sơ, từ')} {shortDay(days[0]?.day ?? '')} {i18n.t('đến')} {shortDay(days.at(-1)?.day ?? '')}
                </p>
                <div className="sr-only">
                    <table>
                        <caption>{i18n.t('Số hồ sơ ứng tuyển theo ngày')}</caption>
                        <tbody>
                            {days.map((d) => (
                                <tr key={d.day}>
                                    <th scope="row">{shortDay(d.day)}</th>
                                    <td>{d.count}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Panel>
            <Panel title={i18n.t('Ngành nghề nhiều tin nhất')}>
                {data.data.topCategories.length === 0 ? (
                    <p className="text-sm text-muted">{i18n.t('Chưa có dữ liệu.')}</p>
                ) : (
                    <ol className="space-y-2 text-sm">
                        {data.data.topCategories.map((c) => (
                            <li key={c.name} className="flex justify-between gap-3">
                                <span>{c.name}</span>
                                <span className="tnum text-muted">{c.jobs} tin</span>
                            </li>
                        ))}
                    </ol>
                )}
            </Panel>
        </div>
    );
};

export default InsightsPanels;
