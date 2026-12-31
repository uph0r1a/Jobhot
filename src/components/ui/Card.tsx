import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface CardProps {
    title?: string | undefined;
    action?: ReactNode;
    className?: string | undefined;
    children: ReactNode;
}

const Card = ({ title, action, className, children }: CardProps) => (
    <section className={cn('rounded-card border border-line bg-surface p-5', className)}>
        {(title || action) && (
            <div className="mb-4 flex items-center justify-between gap-3">
                {title && <h3 className="text-[15px]">{title}</h3>}
                {action}
            </div>
        )}
        {children}
    </section>
);

export default Card;
