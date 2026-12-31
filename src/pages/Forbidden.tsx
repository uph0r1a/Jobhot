import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import Button from '../components/ui/Button';
import SystemPage from '../components/ui/SystemPage';
import { homePathFor, signOut, useSession } from '../lib/auth';

/** 403: signed in, but with a role that may not open this page (an employer on /admin, a seeker on /employer). */
const Forbidden = () => {
    const { t } = useTranslation();
    const { role } = useSession();
    const home = role === 'user' || !role ? '/' : homePathFor(role);

    return (
        <SystemPage
            code="403"
            title={t('Bạn không có quyền xem trang này')}
            standalone
            actions={
                <>
                    <Button as={Link} to={home} size="lg">
                        {home === '/' ? t('Về trang chủ') : t('Về bảng điều khiển của tôi')}
                    </Button>
                    <Button as={Link} to="/login" size="lg" variant="secondary" onClick={signOut}>
                        {t('Đăng nhập tài khoản khác')}
                    </Button>
                </>
            }
        >
            {t('Tài khoản hiện tại không được phép mở trang này. Nếu bạn nghĩ đây là nhầm lẫn, hãy đăng nhập bằng đúng tài khoản hoặc liên hệ quản trị viên.')}
        </SystemPage>
    );
};

export default Forbidden;
