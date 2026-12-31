import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { rest } from '../../lib/api';
import * as schemas from '../../lib/apiSchemas';
import { getSession, patchSession, useSession } from '../../lib/auth';

// FEAT-12: keeps an active session alive, and says so when one has ended so the person can sign in and come back.

const EVERY = 30 * 60 * 1000;
let renewedAt = 0;
let readAt = 0;

/** NEW-18: the name, e-mail or role may have been changed in another tab, on another device or by an administrator. */
const readIdentity = async () => {
    const result = await rest('/me', { schema: schemas.sessionUser });
    // Signed out while waiting: the answer must not sign the page back in.
    if (!result.ok || !result.data || !getSession().isLoggedIn) return;
    const { role, name, email, industry, company, avatar } = result.data;
    patchSession({ role, name, email, industry, company, avatar });
};

const expired = (): boolean => {
    try {
        return sessionStorage.getItem('jobhot.expired') === '1';
    } catch {
        return false;
    }
};

const SessionWatcher = () => {
    const { isLoggedIn, rememberMe } = useSession();
    const { pathname, search } = useLocation();
    const { t } = useTranslation();
    const [wake, setWake] = useState(0);

    useEffect(() => {
        const seen = () => document.visibilityState === 'visible' && setWake(Date.now());
        document.addEventListener('visibilitychange', seen);
        return () => document.removeEventListener('visibilitychange', seen);
    }, []);

    // Renewed only while the person is using the app: on a page change or on coming back to the tab.
    useEffect(() => {
        if (!isLoggedIn) return;
        try {
            sessionStorage.removeItem('jobhot.expired');
        } catch {
            // Storage blocked: there is no flag to clear.
        }
        // Coming back to the tab or changing page reads the identity again, at most once a minute. Sign-in and app start have just read it.
        if (!readAt) readAt = Date.now();
        else if (Date.now() - readAt >= 60_000) {
            readAt = Date.now();
            void readIdentity();
        }
        if (Date.now() - renewedAt < EVERY) return;
        renewedAt = Date.now();
        void rest('/auth/refresh', { method: 'POST', body: { rememberMe } });
    }, [isLoggedIn, rememberMe, pathname, wake]);

    if (isLoggedIn || !expired()) return null;

    // On the sign-in page the link would point at itself; `from` is already in the router state there.
    return (
        <div role="alert" className="fixed inset-x-4 bottom-4 mb-[env(safe-area-inset-bottom)] z-50 mx-auto max-w-md rounded-card border border-line bg-surface p-4 text-sm shadow-lg">
            {t('Phiên đăng nhập đã hết hạn.')}{' '}
            {pathname !== '/login' && (
                <Link className="font-semibold text-ember-deep underline" to="/login" state={{ from: pathname + search }}>
                    {t('Đăng nhập lại')}
                </Link>
            )}
        </div>
    );
};

export default SessionWatcher;
