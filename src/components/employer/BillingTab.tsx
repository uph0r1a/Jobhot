import i18n from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import { money, PLANS, quote, type Plan } from '../../lib/billing';
import { formatDate } from '../../lib/format';
import type { BillingViewDto } from '../../types/rest';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import Dialog from '../ui/Dialog';
import Skeleton from '../ui/Skeleton';
import { ErrorState, Notice } from '../ui/States';
import * as schemas from '../../lib/apiSchemas';
import type { FeatureInput, PurchaseInput } from '../../lib/api.generated';

type Job = BillingViewDto['jobs'][number];
type Receipt = BillingViewDto['history'][number];
type Selection = { plan: Plan } | { job: Job } | { receipt: Receipt } | null;

/** After Stripe sends the buyer back, the signed webhook may still be on its way: look again a few times. */
const POLL_MS = 2500;
const MAX_POLLS = 8;

const FAQ = [
    [
        'Tin nổi bật hoạt động thế nào?',
        'Mỗi lượt đưa một tin đang tuyển lên trên các tin thường trong kết quả tìm kiếm phù hợp, kèm nhãn tài trợ, trong 7 ngày (Pro) hoặc 14 ngày (Business), nhưng không quá ngày gói hết hạn.',
    ],
    ['Tôi có đổi gói được không?', 'Bạn có thể mua gói mới khi gói hiện tại hết hạn. Gói không tự gia hạn; tin đăng thường của bạn vẫn được giữ.'],
    ['Thanh toán bằng cách nào?', 'Thẻ, qua trang Stripe Checkout, bằng đồng Việt Nam. Gói chỉ được kích hoạt khi thanh toán đã được xác minh.'],
    ['Lượt nổi bật có hạn bao lâu?', 'Gói tháng dùng trong 30 ngày. Gói năm gồm 12 kỳ 30 ngày, nhận toàn bộ lượt ngay. Lượt chưa dùng hết hạn cùng gói.'],
] as const;

const card = 'rounded-card border border-line bg-surface p-5 sm:p-6';

const BillingTab = ({ returned }: { returned: string | null }) => {
    const { data, error, reload } = useRest('/billing', schemas.billingView);
    const [months, setMonths] = useState<1 | 12>(1);
    const [selection, setSelection] = useState<Selection>(null);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState('');
    const [done, setDone] = useState('');
    const polls = useRef(0);

    const waiting = returned === 'return' && data !== undefined && !data.expires;

    useEffect(() => {
        if (!waiting || polls.current >= MAX_POLLS) return undefined;
        const timer = setTimeout(() => {
            polls.current += 1;
            reload();
        }, POLL_MS);
        return () => clearTimeout(timer);
    }, [waiting, data, reload]);

    if (!data) {
        if (error) return <ErrorState message={error} onRetry={reload} />;
        return (
            <div className="space-y-4" role="status" aria-label={i18n.t('Đang tải gói tuyển dụng')}>
                <Skeleton className="h-20" />
                <Skeleton className="h-72" />
            </div>
        );
    }

    const close = () => {
        if (busy) return;
        setSelection(null);
        setFailure('');
    };

    const buy = async (plan: Plan) => {
        setBusy(true);
        setFailure('');
        const result = await rest('/billing/purchase', { schema: schemas.checkout, method: 'POST', body: { plan: plan.name, months } satisfies PurchaseInput });
        if (result.ok && result.data?.url) return window.location.assign(result.data.url);
        setBusy(false);
        setFailure(result.message || i18n.t('Không mở được trang thanh toán. Vui lòng thử lại.'));
    };

    const feature = async (job: Job) => {
        setBusy(true);
        setFailure('');
        const result = await rest('/billing/feature', { method: 'POST', body: { job: job.id } satisfies FeatureInput });
        setBusy(false);
        if (!result.ok) return setFailure(result.message || i18n.t('Không thể làm nổi bật tin này.'));
        setSelection(null);
        setDone(i18n.t('Tin “{{title}}” đã được làm nổi bật.', { title: job.title }));
        reload();
    };

    return (
        <div className="max-w-5xl space-y-8">
            {returned === 'cancel' && <Notice tone="info">{i18n.t('Đã hủy thanh toán. Gói của bạn không thay đổi.')}</Notice>}
            {returned === 'return' &&
                (data.expires ? (
                    <Notice tone="success">{i18n.t('Thanh toán đã được xác minh. Gói của bạn đang hoạt động.')}</Notice>
                ) : (
                    <Notice tone="info">{i18n.t('Đang chờ xác nhận thanh toán. Vui lòng xem lại lịch sử sau ít phút.')}</Notice>
                ))}
            {done && <Notice tone="success">{done}</Notice>}
            {error && <Notice>{error}</Notice>}
            {!data.ready && <Notice tone="warn">{i18n.t('Thanh toán chưa được cấu hình nên hiện chưa thể mua gói.')}</Notice>}

            <section aria-labelledby="billing-plans">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 id="billing-plans" className="text-2xl">
                            {i18n.t('Gói tuyển dụng')}
                        </h2>
                        <p className="text-sm text-muted">
                            {data.expires
                                ? i18n.t('Gói {{plan}} đến {{value}} · còn {{left}} lượt nổi bật', { plan: data.plan, value: formatDate(data.expires), left: data.left })
                                : i18n.t('Bạn đang dùng gói Free.')}
                        </p>
                    </div>
                    <div role="group" aria-label={i18n.t('Kỳ thanh toán')} className="flex gap-2">
                        {([1, 12] as const).map((value) => (
                            <Button key={value} variant={months === value ? 'primary' : 'soft'} aria-pressed={months === value} onClick={() => setMonths(value)}>
                                {value === 1 ? i18n.t('Theo tháng') : i18n.t('Theo năm (giảm 20%)')}
                            </Button>
                        ))}
                    </div>
                </div>
                <ul className="grid gap-4 lg:grid-cols-3">
                    {PLANS.map((plan) => {
                        const current = plan.name === data.plan;
                        return (
                            <li key={plan.name} className={`${card} flex flex-col gap-3`}>
                                <h3 className="text-xl">{plan.name}</h3>
                                <p className="text-sm text-muted">{plan.description}</p>
                                <p className="text-2xl font-bold">
                                    {money(quote(plan.price, months))}
                                    <span className="text-sm font-normal text-muted"> / {months === 1 ? i18n.t('tháng') : i18n.t('năm')}</span>
                                </p>
                                <p className="grow text-sm">
                                    {plan.price === 0
                                        ? i18n.t('Đăng tin thường, hồ sơ công ty và quản lý ứng viên.')
                                        : i18n.t('{{value}} lượt nổi bật, mỗi lượt tối đa {{days}} ngày, lên đầu kết quả tìm kiếm kèm nhãn tài trợ.', {
                                              value: plan.credits * months,
                                              days: plan.days,
                                          })}
                                </p>
                                {current && <Chip tone="ember">{i18n.t('Gói hiện tại')}</Chip>}
                                {!current && plan.price > 0 && (
                                    <Button block disabled={!data.ready || !!data.expires} onClick={() => setSelection({ plan })}>
                                        {data.expires ? i18n.t('Mua được khi gói hiện tại hết hạn') : i18n.t('Mua gói {{name}}', { name: plan.name })}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </section>

            <section aria-labelledby="billing-jobs" className={card}>
                <h2 id="billing-jobs" className="text-2xl">
                    {i18n.t('Tin nổi bật')}
                </h2>
                {data.jobs.length === 0 && <p className="mt-2 text-sm text-muted">{i18n.t('Chưa có tin đang tuyển. Hãy đăng tin trước.')}</p>}
                <ul className="divide-y divide-line">
                    {data.jobs.map((job) => (
                        <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div className="min-w-0">
                                <p className="break-words font-bold">{job.title}</p>
                                <p className="text-sm text-muted">{job.location}</p>
                            </div>
                            {job.until ? (
                                <Chip tone="ember">
                                    {i18n.t('Nổi bật đến')} {formatDate(job.until)}
                                </Chip>
                            ) : (
                                <Button
                                    variant="secondary"
                                    disabled={!data.expires || data.left < 1}
                                    aria-label={i18n.t('Làm nổi bật: {{title}}', { title: job.title })}
                                    onClick={() => setSelection({ job })}
                                >
                                    {i18n.t('Làm nổi bật')}
                                </Button>
                            )}
                        </li>
                    ))}
                </ul>
            </section>

            <section aria-labelledby="billing-history" className={card}>
                <h2 id="billing-history" className="text-2xl">
                    {i18n.t('Lịch sử thanh toán')}
                </h2>
                {data.history.length === 0 && <p className="mt-2 text-sm text-muted">{i18n.t('Chưa có giao dịch nào.')}</p>}
                <ul className="divide-y divide-line">
                    {data.history.map((receipt) => (
                        <li key={receipt.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div>
                                <p className="font-bold">
                                    {receipt.plan} · {receipt.months * 30} {i18n.t('ngày')}
                                </p>
                                <p className="text-sm text-muted">
                                    {formatDate(receipt.paidAt)} · {money(receipt.amount)}
                                </p>
                            </div>
                            <Button
                                variant="ghost"
                                aria-label={i18n.t('Biên nhận {{plan}} ngày {{value}}', { plan: receipt.plan, value: formatDate(receipt.paidAt) })}
                                onClick={() => setSelection({ receipt })}
                            >
                                {i18n.t('Biên nhận')}
                            </Button>
                        </li>
                    ))}
                </ul>
            </section>

            <section aria-labelledby="billing-faq">
                <h2 id="billing-faq" className="mb-3 text-2xl">
                    {i18n.t('Câu hỏi thường gặp')}
                </h2>
                {FAQ.map(([question, answer]) => (
                    <details key={question} className="border-b border-line py-1">
                        <summary className="flex min-h-11 cursor-pointer items-center font-bold focus-ring">{i18n.t(question)}</summary>
                        <p className="pb-3 text-sm text-muted">{i18n.t(answer)}</p>
                    </details>
                ))}
            </section>

            {selection && 'plan' in selection && (
                <Dialog title={i18n.t('Mua gói {{name}}', { name: selection.plan.name })} onClose={close}>
                    <p>
                        {months * 30} {i18n.t('ngày ·')} {selection.plan.credits * months} {i18n.t('lượt nổi bật · tổng')} <strong>{money(quote(selection.plan.price, months))}</strong>
                        {i18n.t('. Thanh toán một lần, không tự gia hạn.')}
                    </p>
                    {failure && <Notice className="mt-4">{failure}</Notice>}
                    <Button block className="mt-5" loading={busy} onClick={() => void buy(selection.plan)}>
                        {i18n.t('Tiếp tục tới Stripe')}
                    </Button>
                </Dialog>
            )}
            {selection && 'job' in selection && (
                <Dialog title={i18n.t('Làm nổi bật tin')} onClose={close}>
                    <p>{i18n.t('“{{title}}”: dùng 1 lượt, không hoàn lại. Thời gian nổi bật không vượt quá ngày gói hết hạn.', { title: selection.job.title })}</p>
                    {failure && <Notice className="mt-4">{failure}</Notice>}
                    <Button block className="mt-5" loading={busy} onClick={() => void feature(selection.job)}>
                        {i18n.t('Dùng 1 lượt')}
                    </Button>
                </Dialog>
            )}
            {selection && 'receipt' in selection && (
                <Dialog title={i18n.t('Biên nhận JobHot')} onClose={close}>
                    <dl data-receipt className="space-y-1 break-words">
                        <dt className="sr-only">{i18n.t('Công ty')}</dt>
                        <dd className="font-bold">{data.company}</dd>
                        <dt className="sr-only">{i18n.t('Gói')}</dt>
                        <dd>
                            {selection.receipt.plan} · {selection.receipt.months * 30} {i18n.t('ngày ·')} {money(selection.receipt.amount)}
                        </dd>
                        <dt className="sr-only">{i18n.t('Ngày thanh toán')}</dt>
                        <dd>
                            {i18n.t('Đã thanh toán qua Stripe ngày')} {formatDate(selection.receipt.paidAt)}
                        </dd>
                        <dt className="sr-only">{i18n.t('Mã giao dịch')}</dt>
                        <dd className="text-sm text-muted">{selection.receipt.id}</dd>
                    </dl>
                    <Button block variant="secondary" className="mt-5 print:hidden" onClick={() => window.print()}>
                        {i18n.t('In hoặc lưu PDF')}
                    </Button>
                </Dialog>
            )}
        </div>
    );
};

export default BillingTab;
