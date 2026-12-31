import i18n from '../../i18n';
/** First Tab stop of every page: jumps over the navigation to `<main id="main">`. Invisible until it has the keyboard focus (UI-16, WCAG 2.4.1). */
const SkipLink = () => (
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-control focus:bg-ink focus:px-4 focus:py-2 focus:text-cream">
        {i18n.t('Bỏ qua đến nội dung')}
    </a>
);

export default SkipLink;
