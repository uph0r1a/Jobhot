import { useEffect, type ReactNode } from 'react';
import { cx } from '../../lib/format';
import Logo from './Logo';
import SkipLink from './SkipLink';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export type SystemCode = '404' | '403' | '500' | '503';

interface SystemPageProps {
    code: SystemCode;
    title: string;
    children: ReactNode;
    /** Buttons and links under the text. */
    actions?: ReactNode;
    /**
     * `standalone`: the page is the whole screen (logo on top, its own <main>): the 403 page, the 500 page and the maintenance screen, which cannot count on the header and footer.
     * Otherwise it fills the <main> of the layout it sits in (the 404 page).
     */
    standalone?: boolean;
    /** Tell search engines not to index it. */
    noindex?: boolean;
}

/** Adds <meta name="robots" content="noindex"> while mounted. */
const useNoIndex = (enabled: boolean): void => {
    useEffect(() => {
        if (!enabled) return undefined;
        const meta = document.createElement('meta');
        meta.name = 'robots';
        meta.content = 'noindex';
        document.head.appendChild(meta);
        return () => {
            meta.remove();
        };
    }, [enabled]);
};

/** One look for every page that says "something is not as expected": a large code, a plain sentence about it, and the way out (UI-14). */
const SystemPage = ({ code, title, children, actions, standalone = false, noindex = true }: SystemPageProps) => {
    useDocumentTitle(title);
    useNoIndex(noindex);

    const body = (
        <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-16 text-center md:py-24" data-system-page={code}>
            <p aria-hidden="true" className="font-display text-[96px] font-bold leading-[1.15] tracking-[-0.04em] text-ember-deep md:text-[128px]">
                {code}
            </p>
            <h1 className="mt-4 text-3xl md:text-4xl">{title}</h1>
            <div className="reading mt-3 max-w-md text-[15px] leading-relaxed text-muted">{children}</div>
            {actions && <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">{actions}</div>}
        </div>
    );

    if (!standalone) return body;

    return (
        <div className={cx('flex min-h-svh flex-col bg-cream')}>
            <SkipLink />
            <header className="mx-auto w-full max-w-[1200px] px-4 pt-6 md:px-12">
                <Logo />
            </header>
            <main id="main" className="flex flex-1 items-center">
                {body}
            </main>
        </div>
    );
};

export default SystemPage;
