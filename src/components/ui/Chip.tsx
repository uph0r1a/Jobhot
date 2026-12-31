import type { HTMLAttributes } from 'react';
import { cva } from 'class-variance-authority';

// Status colours always travel with text (and usually an icon) — colour is never the only signal.
export type ChipTone = 'neutral' | 'sunken' | 'ember' | 'warn' | 'success' | 'danger' | 'info';

const chip = cva('inline-flex items-center gap-1 rounded-pill px-3 py-1.5 text-[13px] font-semibold leading-none whitespace-nowrap', {
    variants: {
        tone: {
            neutral: 'bg-line text-ink',
            sunken: 'bg-sunken text-ink',
            ember: 'bg-ember-soft text-ember-deep',
            warn: 'bg-warn-soft text-warn-ink',
            success: 'bg-success-soft text-success',
            danger: 'bg-danger-soft text-danger',
            info: 'bg-info-soft text-info',
        } satisfies Record<ChipTone, string>,
    },
});

interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
    tone?: ChipTone;
}

const Chip = ({ tone = 'neutral', className, children, ...props }: ChipProps) => (
    <span className={chip({ tone, className })} {...props}>
        {children}
    </span>
);

export default Chip;
