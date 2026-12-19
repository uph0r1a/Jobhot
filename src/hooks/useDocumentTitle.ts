import { useEffect } from 'react';

const useDocumentTitle = (title?: string | null): void => {
    useEffect(() => {
        document.title = title ? `${title} · JobHot` : 'JobHot — Tìm việc làm nhanh';
    }, [title]);
};

export default useDocumentTitle;
