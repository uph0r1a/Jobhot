import { Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import SiteHeader from './SiteHeader';
import SiteFooter from './SiteFooter';
import MobileNav from './MobileNav';
import { useSession } from '../../lib/auth';
import { hidesTabBar } from '../../routes/manifest';

const PublicLayout = () => {
    const { pathname } = useLocation();
    const { role, isLoggedIn } = useSession();

    useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

    const showMobileNav = (!isLoggedIn || role === 'user') && !hidesTabBar(pathname);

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
