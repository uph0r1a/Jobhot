import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import Button from '../components/ui/Button';
import SystemPage from '../components/ui/SystemPage';

/** 404: shown inside the public layout, so the visitor keeps the header and the search. (A static host answers 200 for it; see docs/system-pages.md.) */
const NotFound = () => {
    const { t } = useTranslation();

    return (
        <SystemPage
            code="404"
            title={t('Không tìm thấy trang')}
            actions={
                <>
                    <Button as={Link} to="/" size="lg">
                        {t('Về trang chủ')}
                    </Button>
                    <Button as={Link} to="/jobs" size="lg" variant="secondary">
                        {t('Xem việc làm')}
                    </Button>
                </>
            }
        >
            {t('Địa chỉ này không tồn tại hoặc đã được chuyển đi. Hãy kiểm tra lại đường dẫn, hoặc quay về trang chủ để tìm việc.')}
        </SystemPage>
    );
};

export default NotFound;
