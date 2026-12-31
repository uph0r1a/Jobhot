import i18n from '../i18n';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import Dialog from '../components/ui/Dialog';
import Button from '../components/ui/Button';
import { ToastProvider } from '../components/ui/Toast';
import MaintenanceGate from '../components/system/MaintenanceGate';
import { getSession } from '../lib/auth';

type RequireLogin = (reason?: string) => boolean;

const LoginPromptContext = createContext<RequireLogin>(() => false);

/** `const requireLogin = useLoginPrompt(); if (!requireLogin('để lưu việc làm')) return;` */
export const useLoginPrompt = () => useContext(LoginPromptContext);

const AppProviders = ({ children }: { children: ReactNode }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const [promptReason, setPromptReason] = useState<string | null>(null);

    const requireLogin = useCallback<RequireLogin>((reason = i18n.t('để tiếp tục')) => {
        if (getSession().isLoggedIn) return true;
        setPromptReason(reason);
        return false;
    }, []);

    const goTo = (path: string) => {
        setPromptReason(null);
        void navigate(path, { state: { from: location.pathname + location.search } });
    };

    return (
        <ToastProvider>
            <LoginPromptContext.Provider value={requireLogin}>
                <MaintenanceGate>{children}</MaintenanceGate>
                {promptReason && (
                    <Dialog onClose={() => setPromptReason(null)} title={i18n.t('Đăng nhập để tiếp tục')} description={i18n.t('Bạn cần đăng nhập {{promptReason}}.', { promptReason })} size="sm">
                        <div className="mt-2 flex flex-col gap-3">
                            <Button size="lg" onClick={() => goTo('/login')}><Lock className="size-4" aria-hidden="true" />{i18n.t('Đăng nhập')}</Button>
                            <Button size="lg" variant="secondary" onClick={() => goTo('/register')}>{i18n.t('Tạo tài khoản mới')}</Button>
                        </div>
                    </Dialog>
                )}
            </LoginPromptContext.Provider>
        </ToastProvider>
    );
};

export default AppProviders;
