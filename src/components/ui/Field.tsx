import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { cx } from '../../lib/format';

const CONTROL =
    'w-full rounded-control border bg-surface px-4 text-base text-ink placeholder:text-muted focus-ring disabled:bg-sunken disabled:text-muted';
const BORDER_OK = 'border-line-strong';
const BORDER_ERROR = 'border-danger';

/** Props the wrapper hands to the control so label, hint and error are wired up for assistive tech. */
export interface A11yProps {
    id: string;
    'aria-describedby': string | undefined;
    'aria-invalid': true | undefined;
    'aria-required': true | undefined;
}

interface FieldOwnProps {
    label?: ReactNode;
    hint?: ReactNode;
    error?: string | undefined;
    required?: boolean | undefined;
    optional?: boolean;
    className?: string | undefined;
}

interface FieldProps extends FieldOwnProps {
    children: (a11y: A11yProps) => ReactNode;
}

/** Label + control + hint/error wiring (aria-describedby, aria-invalid). Render-prop gives the control its ids. */
export const Field = ({ label, hint, error, required, optional, className, children }: FieldProps) => {
    const id = useId();
    const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;

    return (
        <div className={cx('flex flex-col gap-1.5', className)}>
            {label && (
                <label htmlFor={id} className="text-sm font-semibold text-ink">
                    {label}
                    {required && <span className="text-danger" aria-hidden="true"> *</span>}
                    {optional && <span className="font-normal text-muted"> (tuỳ chọn)</span>}
                </label>
            )}
            {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, 'aria-required': required || undefined })}
            {hint && !error && <p id={`${id}-hint`} className="text-[13px] text-muted">{hint}</p>}
            {error && <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
        </div>
    );
};

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'required'> &
    FieldOwnProps & {
        inputClassName?: string;
        trailing?: ReactNode;
    };

export const TextField = ({ label, hint, error, required, optional, className, inputClassName, trailing, ...props }: TextFieldProps) => (
    <Field label={label} hint={hint} error={error} required={required} optional={optional} className={className}>
        {(a11y) => (
            <div className="relative">
                <input {...a11y} {...props} className={cx(CONTROL, 'h-12', error ? BORDER_ERROR : BORDER_OK, trailing ? 'pr-12' : false, inputClassName)} />
                {trailing && <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div>}
            </div>
        )}
    </Field>
);

type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'required'> & FieldOwnProps;

export const SelectField = ({ label, hint, error, required, optional, className, children, ...props }: SelectFieldProps) => (
    <Field label={label} hint={hint} error={error} required={required} optional={optional} className={className}>
        {(a11y) => (
            <div className="relative">
                <select {...a11y} {...props} className={cx(CONTROL, 'h-12 appearance-none pr-11', error ? BORDER_ERROR : BORDER_OK)}>
                    {children}
                </select>
                <ChevronDown className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
            </div>
        )}
    </Field>
);

type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className' | 'required'> & FieldOwnProps;

export const TextArea = ({ label, hint, error, required, optional, className, ...props }: TextAreaProps) => (
    <Field label={label} hint={hint} error={error} required={required} optional={optional} className={className}>
        {(a11y) => <textarea {...a11y} {...props} className={cx(CONTROL, 'min-h-28 resize-y py-3 leading-relaxed', error ? BORDER_ERROR : BORDER_OK)} />}
    </Field>
);

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & {
    label: ReactNode;
    className?: string;
};

export const Checkbox = ({ label, className, ...props }: CheckboxProps) => (
    <label className={cx('group flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink', className)}>
        <input type="checkbox" className="peer sr-only" {...props} />
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md border-[1.5px] border-line-strong bg-surface text-on-solid transition-colors peer-checked:border-ember-solid peer-checked:bg-ember-solid peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100">
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
        </span>
        <span>{label}</span>
    </label>
);

/** Compact controls for dense tables / filter bars (employer + admin). */
export const DenseInput = ({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} className={cx('h-11 w-full rounded-control lg:h-10 border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-muted focus-ring', className)} />
);

export const DenseSelect = ({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) => (
    <div className={cx('relative', className)}>
        <select {...props} className="h-11 w-full appearance-none lg:h-10 rounded-control border border-line-strong bg-surface pl-3 pr-9 text-sm text-ink focus-ring">
            {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
    </div>
);
