import { openConsentPanel } from '../../lib/consent';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
import { useSession } from '../../lib/auth';

export const EmployerCta = () => {
    const { role } = useSession();
    const employerTarget = role === 'employer' ? '/employer' : '/register';

    return (
        <section className="bg-band px-4 py-16 text-on-band md:px-12" aria-labelledby="employer-cta">
            <div className="mx-auto flex max-w-[1104px] flex-col justify-between gap-8 md:flex-row md:items-center">
                <div>
                    <h2 id="employer-cta" className="text-4xl">Bạn đang tuyển người?</h2>
                    <p className="mt-2 text-base text-on-band/85">Đăng tin, nhận hồ sơ và quản lý ứng viên ở một nơi.</p>
                </div>
                {role !== 'admin' && (
                    <Button as={Link} to={employerTarget} size="lg" className="self-start md:self-auto">Đăng tin tuyển dụng</Button>
                )}
            </div>
        </section>
    );
};

const linkClass = 'inline-flex min-h-11 items-center rounded-md text-on-band/85 lg:min-h-0 lg:py-1 underline-offset-4 hover:text-on-band hover:underline focus-ring';

const SiteFooter = () => (
    <footer className="bg-band px-4 py-10 text-sm text-on-band/85 md:px-12">
        <div className="mx-auto flex max-w-[1104px] flex-col justify-between gap-4 md:flex-row">
            <span>© {new Date().getFullYear()} JobHot</span>
            <nav aria-label="Chân trang" className="flex flex-wrap gap-x-6 gap-y-1">
                <Link to="/jobs" className={linkClass}>Việc làm</Link>
                <Link to="/about" className={linkClass}>Về JobHot</Link>
                <Link to="/contact" className={linkClass}>Liên hệ</Link>
                <Link to="/terms" className={linkClass}>Điều khoản</Link>
                <Link to="/privacy" className={linkClass}>Quyền riêng tư</Link>
                <button type="button" onClick={openConsentPanel} className={linkClass}>Cài đặt riêng tư</button>
            </nav>
        </div>
    </footer>
);

export default SiteFooter;
