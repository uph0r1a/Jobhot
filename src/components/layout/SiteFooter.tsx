import i18n from '../../i18n';
import { lazy, Suspense } from 'react';
import { openConsentPanel } from '../../lib/consent';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
// Below the fold on every page, so it does not take any of the first download's budget (scripts/vitals.test.ts).
const ThemeSwitch = lazy(() => import('./ThemeSwitch'));
import { useSession } from '../../lib/auth';
import { canOpen, type RoutePath } from '../../routes/manifest';

export const EmployerCta = () => {
    const { role } = useSession();
    const employerTarget: RoutePath = role === 'employer' ? '/employer' : '/register';

    return (
        <section className="bg-band px-page py-16 text-on-band" aria-labelledby="employer-cta">
            <div className="mx-auto flex max-w-[1104px] flex-col justify-between gap-8 md:flex-row md:items-center">
                <div>
                    <h2 id="employer-cta" className="text-4xl">{i18n.t('Bạn đang tuyển người?')}</h2>
                    <p className="mt-2 text-base text-on-band/85">{i18n.t('Đăng tin, nhận hồ sơ và quản lý ứng viên ở một nơi.')}</p>
                </div>
                {canOpen(employerTarget, role) && (
                    <Button as={Link} to={employerTarget} size="lg" className="self-start md:self-auto">{i18n.t('Đăng tin tuyển dụng')}</Button>
                )}
            </div>
        </section>
    );
};

const linkClass = 'inline-flex min-h-11 items-center rounded-md text-on-band/85 lg:min-h-0 lg:py-1 underline-offset-4 hover:text-on-band hover:underline focus-ring';

const LINKS: Array<{ to: RoutePath; label: string }> = [
    { to: '/jobs', get label() {
        return i18n.t('Việc làm');
    } },
    { to: '/about', get label() {
        return i18n.t('Về JobHot');
    } },
    { to: '/contact', get label() {
        return i18n.t('Liên hệ');
    } },
    { to: '/terms', get label() {
        return i18n.t('Điều khoản');
    } },
    { to: '/privacy', get label() {
        return i18n.t('Quyền riêng tư');
    } },
];

const SiteFooter = () => (
    <footer className="bg-band px-page py-10 text-sm text-on-band/85">
        <Suspense>
            <ThemeSwitch />
        </Suspense>
        <div className="mx-auto flex max-w-[1104px] flex-col justify-between gap-4 md:flex-row">
            <span>© {new Date().getFullYear()} JobHot</span>
            <nav aria-label={i18n.t('Chân trang')} className="flex flex-wrap gap-x-6 gap-y-1">
                {LINKS.map(({ to, label }) => (
                    <Link key={to} to={to} className={linkClass}>{label}</Link>
                ))}
                <button type="button" onClick={openConsentPanel} className={linkClass}>{i18n.t('Cài đặt riêng tư')}</button>
            </nav>
        </div>
    </footer>
);

export default SiteFooter;
