import i18n from '../../i18n';
import type { ReactNode } from 'react';
import { AlertTriangle, type LucideIcon } from 'lucide-react';
import Button from './Button';
import { cx } from '../../lib/format';

interface EmptyStateProps {
    icon?: LucideIcon;
    title: string;
    children?: ReactNode;
    action?: ReactNode;
    className?: string;
}

export const EmptyState = ({ icon: Icon, title, children, action, className }: EmptyStateProps) => (
    <div className={cx('flex flex-col items-center px-6 py-16 text-center', className)}>
        {Icon && (
            <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-sunken text-ink">
                <Icon className="size-7" aria-hidden="true" />
            </span>
        )}
        <h2 className="text-2xl">{title}</h2>
        {children && <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted">{children}</p>}
        {action && <div className="mt-6">{action}</div>}
    </div>
);

interface ErrorStateProps {
    message?: string;
    onRetry?: (() => void) | undefined;
    className?: string;
}

export const ErrorState = ({ message = i18n.t('Không tải được dữ liệu.'), onRetry, className }: ErrorStateProps) => (
    <div role="alert" className={cx('flex flex-col items-center px-6 py-14 text-center', className)}>
        <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
            <AlertTriangle className="size-7" aria-hidden="true" />
        </span>
        <h2 className="text-2xl">{i18n.t('Có lỗi xảy ra')}</h2>
        <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted">{message}</p>
        {onRetry && <Button variant="secondary" className="mt-6" onClick={onRetry}>{i18n.t('Thử lại')}</Button>}
    </div>
);

type NoticeTone = 'danger' | 'success' | 'warn' | 'info';

const NOTICE_TONES: Record<NoticeTone, string> = {
    danger: 'border-danger/30 bg-danger-soft text-danger',
    success: 'border-success/30 bg-success-soft text-success',
    warn: 'border-warn-ink/25 bg-warn-soft text-warn-ink',
    info: 'border-info/30 bg-info-soft text-info',
};

interface NoticeProps {
    tone?: NoticeTone;
    icon?: LucideIcon;
    className?: string;
    children: ReactNode;
}

export const Notice = ({ tone = 'danger', icon: Icon = AlertTriangle, className, children }: NoticeProps) => (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex items-start gap-2.5 rounded-control border px-4 py-3 text-sm font-medium', NOTICE_TONES[tone], className)}>
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div>{children}</div>
    </div>
);
