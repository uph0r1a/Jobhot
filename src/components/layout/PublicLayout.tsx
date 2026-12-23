import { Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import SiteHeader from './SiteHeader';
import SiteFooter from './SiteFooter';
import MobileNav from './MobileNav';
import { useSession } from '../../lib/auth';

// Pages that bring their own sticky bottom bar (job detail) hide the floating tab bar.
const HIDE_MOBILE_NAV = [/^\/messages\/?$/, /^\/jobs\/\d+/];

const PublicLayout = () => {
    const { pathname } = useLocation();
    const { role, isLoggedIn } = useSession();

    useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

    const showMobileNav = (!isLoggedIn || role === 'user') && !HIDE_MOBILE_NAV.some((pattern) => pattern.test(pathname));

    return (
        <div className="flex min-h-dvh flex-col bg-cream">
            <SiteHeader />
            <main id="main" className={showMobileNav ? 'flex-1 pb-28 md:pb-0' : 'flex-1'}>
                <Outlet />
            </main>
            <SiteFooter />
            {showMobileNav && <MobileNav />}
        </div>
    );
};

export default PublicLayout;
