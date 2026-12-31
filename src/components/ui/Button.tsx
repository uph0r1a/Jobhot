import { forwardRef, type ComponentPropsWithoutRef, type ElementType, type ForwardedRef, type ReactElement, type ReactNode, type Ref } from 'react';
import { Loader2 } from 'lucide-react';
import { cva } from 'class-variance-authority';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'dangerSoft';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

// No tailwind-merge here: Button is in the first download (100 KB budget, scripts/vitals.test.ts) and the library alone is about 9 KB gzip.
// A `className` is appended, as before; to replace a variant's class use a more specific one (`h-11 lg:h-9`).
const button = cva(
    'inline-flex items-center justify-center gap-2 whitespace-nowrap font-bold rounded-control transition-colors duration-150 focus-ring disabled:opacity-60 disabled:pointer-events-none',
    {
        variants: {
            variant: {
                // Orange is a fill with ink text — never white text on it (contrast 3.1:1).
                primary: 'bg-ember text-on-ember hover:brightness-95 active:brightness-90',
                secondary: 'border-[1.5px] border-ink text-ink bg-transparent hover:bg-ink hover:text-cream',
                soft: 'bg-sunken text-ink hover:bg-line',
                ghost: 'text-ink hover:bg-sunken',
                danger: 'bg-danger-solid text-on-solid hover:brightness-95',
                dangerSoft: 'bg-danger-soft text-danger border border-danger/30 hover:brightness-95',
            } satisfies Record<ButtonVariant, string>,
            size: { sm: 'h-9 px-3.5 text-sm', md: 'h-11 px-5 text-[15px]', lg: 'h-14 px-6 text-[15px]', icon: 'size-14 text-[15px]' } satisfies Record<ButtonSize, string>,
            block: { true: 'w-full', false: '' },
        },
    },
);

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

// The ref is forwarded because menus and tooltips (`asChild`) anchor themselves to it.
const ButtonBase = <T extends ElementType = 'button'>(
    { as, variant = 'primary', size = 'md', loading = false, block = false, className, children, ...props }: ButtonProps<T>,
    ref: ForwardedRef<Element>,
) => {
    const Component: ElementType = as ?? 'button';
    const isNativeButton = Component === 'button';
    const disabled = (props as { disabled?: boolean }).disabled;

    return (
        <Component
            ref={ref}
            {...(isNativeButton ? { type: 'button' } : {})}
            aria-busy={loading || undefined}
            className={button({ variant, size, block, className })}
            {...props}
            {...(isNativeButton ? { disabled: disabled || loading } : {})}
        >
            {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {children}
        </Component>
    );
};

const Button = forwardRef(ButtonBase as never) as unknown as <T extends ElementType = 'button'>(props: ButtonProps<T> & { ref?: Ref<Element> }) => ReactElement;

export default Button;
