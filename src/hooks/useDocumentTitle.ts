import i18n from '../i18n';
import { useEffect } from 'react';

const useDocumentTitle = (title?: string | null): void => {
    useEffect(() => {
        document.title = title ? `${title} · JobHot` : i18n.t('JobHot — Tìm việc làm nhanh');
    }, [title]);
};

export default useDocumentTitle;
