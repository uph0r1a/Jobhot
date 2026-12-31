import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { cx } from '../../lib/format';

export type ToastType = 'success' | 'error';
type ToastFn = (message: string, type?: ToastType) => void;

interface ToastItem {
    id: number;
    message: string;
    type: ToastType;
}

const ToastContext = createContext<ToastFn>(() => {});

export const useToast = () => useContext(ToastContext);

const ToastViewport = ({ toasts }: { toasts: ToastItem[] }) => (
    <div
        className="pointer-events-none fixed inset-x-4 bottom-[calc(7rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:items-end"
        role="status"
        aria-live="polite"
    >
        {toasts.map((toast) => {
            const Icon = toast.type === 'error' ? AlertCircle : CheckCircle2;

            return (
                <div
                    key={toast.id}
                    className={cx(
                        'animate-pop pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-control border px-4 py-3 text-sm font-semibold shadow-(--shadow-toast)',
                        toast.type === 'error' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-success/30 bg-success-soft text-success',
                    )}
                >
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    {toast.message}
                </div>
            );
        })}
    </div>
);

/** Holds the toast queue; each message leaves after 3.5 s. */
export const ToastProvider = ({ children }: { children: ReactNode }) => {
    const [toasts, setToasts] = useState<ToastItem[]>([]);
    const nextId = useRef(0);
    // NEW-122: one timer per message, so a later one is never cut short by an earlier one; all are dropped with the provider.
    const timers = useRef<number[]>([]);
    useEffect(() => () => timers.current.forEach(clearTimeout), []);

    const toast = useCallback<ToastFn>((message, type = 'success') => {
        const id = nextId.current++;
        setToasts((current) => [...current, { id, message, type }]);
        timers.current.push(window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3500));
    }, []);

    return (
        <ToastContext.Provider value={toast}>
            {children}
            <ToastViewport toasts={toasts} />
        </ToastContext.Provider>
    );
};
