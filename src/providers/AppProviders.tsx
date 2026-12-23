import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, AlertCircle, Lock } from 'lucide-react';
import Dialog from '../components/ui/Dialog';
import Button from '../components/ui/Button';
import MaintenanceGate from '../components/system/MaintenanceGate';
import { getSession } from '../lib/auth';
import { cx } from '../lib/format';

export type ToastType = 'success' | 'error';
type ToastFn = (message: string, type?: ToastType) => void;
type RequireLogin = (reason?: string) => boolean;

interface ToastItem {
    id: number;
    message: string;
    type: ToastType;
}

const ToastContext = createContext<ToastFn>(() => {});
const LoginPromptContext = createContext<RequireLogin>(() => false);

export const useToast = () => useContext(ToastContext);

/** `const requireLogin = useLoginPrompt(); if (!requireLogin('để lưu việc làm')) return;` */
export const useLoginPrompt = () => useContext(LoginPromptContext);

const ToastViewport = ({ toasts }: { toasts: ToastItem[] }) => (
    <div className="pointer-events-none fixed inset-x-4 bottom-[calc(7rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:items-end" role="status" aria-live="polite">
        {toasts.map((toast) => {
            const Icon = toast.type === 'error' ? AlertCircle : CheckCircle2;

            return (
                <div key={toast.id} className={cx('animate-pop pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-control border px-4 py-3 text-sm font-semibold shadow-(--shadow-toast)', toast.type === 'error' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-success/30 bg-success-soft text-success')}>
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    {toast.message}
                </div>
            );
        })}
    </div>
);

const AppProviders = ({ children }: { children: ReactNode }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const [toasts, setToasts] = useState<ToastItem[]>([]);
    const [promptReason, setPromptReason] = useState<string | null>(null);
    const nextId = useRef(0);

    const toast = useCallback<ToastFn>((message, type = 'success') => {
        const id = nextId.current++;
        setToasts((current) => [...current, { id, message, type }]);
        setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3500);
    }, []);

    const requireLogin = useCallback<RequireLogin>((reason = 'để tiếp tục') => {
        if (getSession().isLoggedIn) return true;
        setPromptReason(reason);
        return false;
    }, []);

    const goTo = (path: string) => {
        setPromptReason(null);
        void navigate(path, { state: { from: location.pathname + location.search } });
    };

    return (
        <ToastContext.Provider value={toast}>
            <LoginPromptContext.Provider value={requireLogin}>
                <MaintenanceGate>{children}</MaintenanceGate>
                <ToastViewport toasts={toasts} />
                {promptReason && (
                    <Dialog onClose={() => setPromptReason(null)} title="Đăng nhập để tiếp tục" description={`Bạn cần đăng nhập ${promptReason}.`} size="sm">
                        <div className="mt-2 flex flex-col gap-3">
                            <Button size="lg" onClick={() => goTo('/login')}><Lock className="size-4" aria-hidden="true" />Đăng nhập</Button>
                            <Button size="lg" variant="outline" onClick={() => goTo('/register')}>Tạo tài khoản mới</Button>
                        </div>
                    </Dialog>
                )}
            </LoginPromptContext.Provider>
        </ToastContext.Provider>
    );
};

export default AppProviders;
