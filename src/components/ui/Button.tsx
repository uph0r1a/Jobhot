import type { ComponentPropsWithoutRef, ElementType, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cx } from '../../lib/format';

const BASE =
    'inline-flex items-center justify-center gap-2 whitespace-nowrap font-bold rounded-control transition-colors duration-150 focus-ring disabled:opacity-60 disabled:pointer-events-none';

export type ButtonVariant = 'primary' | 'outline' | 'soft' | 'ghost' | 'danger' | 'dangerSoft';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const VARIANTS: Record<ButtonVariant, string> = {
    // Orange is a fill with ink text — never white text on it (contrast 3.1:1).
    primary: 'bg-ember text-on-ember hover:brightness-95 active:brightness-90',
    outline: 'border-[1.5px] border-ink text-ink bg-transparent hover:bg-ink hover:text-cream',
    soft: 'bg-sunken text-ink hover:bg-line',
    ghost: 'text-ink hover:bg-sunken',
    danger: 'bg-danger-solid text-on-solid hover:brightness-95',
    dangerSoft: 'bg-danger-soft text-danger border border-danger/30 hover:brightness-95',
};

const SIZES: Record<ButtonSize, string> = {
    sm: 'h-9 px-3.5 text-sm',
    md: 'h-11 px-5 text-[15px]',
    lg: 'h-14 px-6 text-[15px]',
    icon: 'size-14 text-[15px]',
};

type ButtonProps<T extends ElementType> = {
    /** Render as another element/component, e.g. `as={Link} to="/jobs"`. */
    as?: T;
    variant?: ButtonVariant;
    size?: ButtonSize;
    loading?: boolean;
    block?: boolean;
    className?: string;
    children?: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, 'as' | 'variant' | 'size' | 'loading' | 'block' | 'className' | 'children'>;

const Button = <T extends ElementType = 'button'>({ as, variant = 'primary', size = 'md', loading = false, block = false, className, children, ...props }: ButtonProps<T>) => {
    const Component: ElementType = as ?? 'button';
    const isNativeButton = Component === 'button';
    const disabled = (props as { disabled?: boolean }).disabled;

    return (
        <Component
            {...(isNativeButton ? { type: 'button', disabled: disabled || loading } : {})}
            aria-busy={loading || undefined}
            className={cx(BASE, VARIANTS[variant], SIZES[size], block && 'w-full', className)}
            {...props}
        >
            {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {children}
        </Component>
    );
};

export default Button;
