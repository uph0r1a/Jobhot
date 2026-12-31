import i18n from '../../i18n';
import { useEffect, useRef, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cx } from '../../lib/format';

/**
 * Accessible modal on the native <dialog> element: focus is trapped and restored by the browser,
 * Esc closes it, the backdrop click closes it. `variant="sheet"` docks to the bottom on phones.
 * Render it conditionally (`{open && <Dialog …/>}`) or pass `open`.
 */
export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

interface DialogProps {
    open?: boolean;
    onClose?: () => void;
    title: string;
    description?: string;
    size?: DialogSize;
    /** `drawer` is a panel on the right edge, full height. */
    variant?: 'center' | 'sheet' | 'drawer';
    hideClose?: boolean;
    children: ReactNode;
    className?: string;
}

// Several dialogs can be open at once: the page scrolls again only when the last one has gone (NEW-170).
let openCount = 0;

const Dialog = ({ open = true, onClose, title, description, size = 'md', variant = 'center', hideClose = false, children, className }: DialogProps) => {
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const descriptionId = useId();

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog || !open) return undefined;

        const previouslyFocused = document.activeElement;
        if (!dialog.open) dialog.showModal();
        openCount += 1;
        document.body.classList.add('overflow-hidden');

        return () => {
            openCount -= 1;
            if (openCount === 0) document.body.classList.remove('overflow-hidden');
            if (dialog.open) dialog.close();
            // While another dialog is still open, only a trigger inside it may take the focus back.
            const stillOpen = document.querySelector('dialog[open]');
            if (previouslyFocused instanceof HTMLElement && (!stillOpen || previouslyFocused.closest('dialog[open]'))) previouslyFocused.focus();
        };
    }, [open]);

    if (!open) return null;

    const widths: Record<DialogSize, string> = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-4xl' };
    const sheetWidths: Record<DialogSize, string> = { sm: 'md:max-w-sm', md: 'md:max-w-md', lg: 'md:max-w-2xl', xl: 'md:max-w-4xl' };

    return (
        // Backdrop click is a pointer convenience only: keyboard users close with Esc (onCancel) or the close button.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events
        <dialog
            ref={ref}
            aria-labelledby={titleId}
            aria-describedby={description ? descriptionId : undefined}
            onCancel={(event) => { event.preventDefault(); onClose?.(); }}
            onClick={(event) => event.target === ref.current && onClose?.()}
            className={cx(
                'fixed overflow-hidden border border-line bg-surface p-0 text-ink shadow-(--shadow-sheet) backdrop:bg-scrim',
                variant === 'drawer' && 'inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-[min(24rem,calc(100%-3rem))] max-w-none rounded-l-[28px]',
                variant !== 'drawer' && 'max-h-[90vh]',
                variant !== 'drawer' && (variant === 'sheet'
                    ? 'animate-sheet inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-[32px] md:inset-0 md:m-auto md:h-fit md:w-[calc(100%-2rem)] md:rounded-[28px]'
                    : 'animate-pop inset-0 m-auto h-fit w-[calc(100%-2rem)] rounded-[28px]'
                ),
                variant !== 'drawer' && (variant === 'sheet' ? sheetWidths[size] : widths[size]),
                className,
            )}
        >
            <div className={cx('flex flex-col', variant === 'drawer' ? 'h-full' : 'max-h-[90vh]')}>
                <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6">
                    <div>
                        <h2 id={titleId} className="text-2xl">{title}</h2>
                        {description && <p id={descriptionId} className="mt-1.5 text-[15px] leading-relaxed text-muted">{description}</p>}
                    </div>
                    {!hideClose && (
                        <button type="button" onClick={onClose} aria-label={i18n.t('Đóng')} className="-mr-2 -mt-1 flex size-11 shrink-0 items-center justify-center rounded-control text-ink hover:bg-sunken focus-ring">
                            <X className="size-5" aria-hidden="true" />
                        </button>
                    )}
                </div>
                <div className="overflow-y-auto px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">{children}</div>
            </div>
        </dialog>
    );
};

export default Dialog;
