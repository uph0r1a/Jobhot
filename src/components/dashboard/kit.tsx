import type { ButtonHTMLAttributes, ReactNode, TdHTMLAttributes } from 'react';
import { AlertTriangle, type LucideIcon } from 'lucide-react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { cx } from '../../lib/format';

export const PageHead = ({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) => (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
            <h2 className="font-sans text-2xl tracking-normal lg:text-[26px]">{title}</h2>
            {sub && <p className="tnum mt-1 text-sm text-muted">{sub}</p>}
        </div>
        {action}
    </div>
);

export const Panel = ({ title, action, className, children }: { title?: string; action?: ReactNode; className?: string; children: ReactNode }) => (
    <section className={cx('rounded-card border border-line bg-surface p-5', className)}>
        {(title || action) && (
            <div className="mb-4 flex items-center justify-between gap-3">
                {title && <h3 className="text-[15px]">{title}</h3>}
                {action}
            </div>
        )}
        {children}
    </section>
);

/** Static facts live on neutral tiles — never ember-soft (direction.md §9). */
export const StatCard = ({ label, value, icon: Icon }: { label: string; value?: number | string | undefined; icon: LucideIcon }) => (
    <div className="flex items-start justify-between rounded-card border border-line bg-surface p-4">
        <div>
            <p className="text-xs font-medium text-muted">{label}</p>
            <p className="tnum mt-1.5 text-3xl font-bold leading-none">{value ?? '—'}</p>
        </div>
        <span className="flex size-10 items-center justify-center rounded-xl bg-sunken"><Icon className="size-5" aria-hidden="true" /></span>
    </div>
);

export const LinkButton = ({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" className={cx('inline-flex min-h-11 items-center rounded-md text-[13px] font-semibold text-ember-deep lg:min-h-0 underline-offset-4 hover:underline focus-ring', className)} {...props} />
);

export interface PillOption {
    value: string;
    label: string;
    count?: number;
}

export const FilterPills = ({ options, value, onChange, label }: { options: PillOption[]; value: string; onChange: (value: string) => void; label: string }) => (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {options.map(({ value: optionValue, label: optionLabel, count }) => (
            <button key={optionValue} type="button" aria-pressed={value === optionValue} onClick={() => onChange(optionValue)} className={cx('min-h-11 rounded-pill border px-4 text-sm font-semibold focus-ring', value === optionValue ? 'border-ink bg-ink text-cream' : 'border-line-strong bg-surface text-ink hover:bg-sunken')}>
                {optionLabel}{count !== undefined && <span className="tnum ml-1.5 opacity-80">({count})</span>}
            </button>
        ))}
    </div>
);

export const TableWrap = ({ children }: { children: ReactNode }) => (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
        <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
);

export const Th = ({ children }: { children: ReactNode }) => <th scope="col" className="whitespace-nowrap border-b border-line bg-sunken px-4 py-3 text-xs font-bold text-muted">{children}</th>;
export const Td = ({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cx('border-b border-line px-4 py-3 align-middle last:border-b-0', className)} {...props} />;

interface ConfirmDialogProps {
    title: string;
    children: ReactNode;
    confirmLabel: string;
    onConfirm: () => void;
    onClose: () => void;
    loading?: boolean;
}

export const ConfirmDialog = ({ title, children, confirmLabel, onConfirm, onClose, loading }: ConfirmDialogProps) => (
    <Dialog size="sm" title={title} onClose={onClose}>
        <div className="flex items-start gap-3 text-[15px] leading-relaxed text-muted">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
            <div>{children}</div>
        </div>
        <div className="mt-6 flex justify-end gap-3">
            <Button variant="outline" onClick={onClose}>Hủy</Button>
            <Button variant="danger" loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
    </Dialog>
);

export const BarRow = ({ label, value, max }: { label: string; value: number; max: number }) => (
    <div className="mb-3 last:mb-0">
        <div className="mb-1 flex justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate">{label}</span>
            <span className="tnum font-bold">{value}</span>
        </div>
        <progress value={value} max={max} aria-label={label} className="block h-2 w-full appearance-none overflow-hidden rounded-pill bg-sunken [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-sunken [&::-webkit-progress-value]:bg-ink" />
    </div>
);
