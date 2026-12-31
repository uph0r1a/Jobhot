import i18n from '../../i18n';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
import { closeConsentPanel, setConsent, useConsent } from '../../lib/consent';

/**
 * The privacy notice (UI-14). Shown on the first visit and again when the visitor opens "Cài đặt riêng tư" in the footer.
 * Two buttons of the same weight: only what is necessary, or also browser error reports. It never blocks the page and never takes the focus.
 */
const ConsentBanner = () => {
    const { choice, panelOpen } = useConsent();
    // Appear once the fonts are in: a font swap would re-wrap the text, and the box (pinned to the bottom edge) would grow upwards, which counts as a layout shift (UI-17).
    const [settled, setSettled] = useState(() => typeof document === 'undefined' || !document.fonts);
    useEffect(() => {
        if (settled) return undefined;
        let live = true;
        const done = () => {
            if (live) setSettled(true);
        };
        void document.fonts.ready.then(done);
        const timer = window.setTimeout(done, 2500);
        return () => {
            live = false;
            window.clearTimeout(timer);
        };
    }, [settled]);
    if ((choice && !panelOpen) || !settled) return null;

    return (
        <section
            aria-labelledby="consent-title"
            data-consent-banner
            className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-xl rounded-card border border-line-strong bg-surface p-4 md:p-5 shadow-(--shadow-menu) md:bottom-4"
        >
            <h2 id="consent-title" className="font-sans text-base font-bold tracking-normal">
                {i18n.t('Quyền riêng tư của bạn')}
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-muted md:text-sm">
                {i18n.t(
                    'JobHot không dùng cookie theo dõi hay quảng cáo; trình duyệt chỉ lưu phiên đăng nhập, lựa chọn của bạn và tìm kiếm đã lưu, tin vừa xem. Bạn có thể cho phép thêm báo cáo lỗi (không kèm thông tin cá nhân) để chúng tôi sửa lỗi nhanh hơn.',
                )}{' '}
                <Link to="/privacy" className="rounded-sm font-semibold text-ember-deep underline underline-offset-4 focus-ring">
                    {i18n.t('Chính sách quyền riêng tư')}
                </Link>
            </p>
            {choice && (
                <p className="mt-2 text-xs text-muted">
                    {i18n.t('Lựa chọn hiện tại:')} {choice.diagnostics ? i18n.t('cho phép báo cáo lỗi') : i18n.t('chỉ dùng phần cần thiết')}.
                </p>
            )}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <Button variant="secondary" className="sm:flex-1" onClick={() => setConsent(false)}>
                    {i18n.t('Chỉ dùng phần cần thiết')}
                </Button>
                <Button variant="secondary" className="sm:flex-1" onClick={() => setConsent(true)}>
                    {i18n.t('Cho phép báo cáo lỗi')}
                </Button>
            </div>
            {choice && (
                <button
                    type="button"
                    onClick={closeConsentPanel}
                    className="mt-3 inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-muted underline underline-offset-4 focus-ring"
                >
                    {i18n.t('Đóng, giữ nguyên')}
                </button>
            )}
        </section>
    );
};

export default ConsentBanner;
