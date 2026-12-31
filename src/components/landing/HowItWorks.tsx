import i18n from '../../i18n';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
import { useSession } from '../../lib/auth';

const STEPS = [
    {
        get title() {
            return i18n.t('Tạo hồ sơ');
        },
        get text() {
            return i18n.t('Đăng ký miễn phí, thêm thông tin và CV của bạn một lần.');
        },
    },
    {
        get title() {
            return i18n.t('Tìm và ứng tuyển');
        },
        get text() {
            return i18n.t('Lọc theo ngành, địa điểm, mức lương rồi ứng tuyển chỉ với một lần bấm.');
        },
    },
    {
        get title() {
            return i18n.t('Theo dõi kết quả');
        },
        get text() {
            return i18n.t('Xem trạng thái từng hồ sơ và nhắn tin với nhà tuyển dụng ngay trong tài khoản.');
        },
    },
];

/** The seeker's three steps and their call to action; the employer's call to action is the band under it (`EmployerCta`). */
const HowItWorks = () => {
    const session = useSession();
    // A signed-in seeker already has an account; an employer or admin is not asked to sign up as one.
    const target = session.isLoggedIn ? { to: '/jobs', label: i18n.t('Xem việc làm') } : { to: '/register', label: i18n.t('Tạo tài khoản tìm việc') };

    return (
        <section aria-labelledby="how-it-works" className="mx-auto max-w-wide px-5 pb-16 md:px-12 md:pb-[72px]">
            <h2 id="how-it-works" className="mb-2 text-[32px] md:text-4xl">
                {i18n.t('Tìm việc trong ba bước')}
            </h2>
            <p className="mb-6 text-muted">{i18n.t('Dành cho ứng viên')}</p>
            <ol className="grid gap-4 md:grid-cols-3">
                {STEPS.map((step, index) => (
                    <li key={step.title} className="rounded-card border border-line bg-surface p-6">
                        <span aria-hidden="true" className="tnum mb-4 flex size-9 items-center justify-center rounded-pill bg-ember font-bold text-on-ember">
                            {index + 1}
                        </span>
                        <h3 className="font-sans text-lg font-bold tracking-normal">{i18n.t(step.title)}</h3>
                        <p className="mt-1 text-muted">{i18n.t(step.text)}</p>
                    </li>
                ))}
            </ol>
            <Button as={Link} to={target.to} size="lg" className="mt-6">
                {i18n.t(target.label)}
            </Button>
        </section>
    );
};

export default HowItWorks;
