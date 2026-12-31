import { useEffect } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useDocumentMeta, { type DocumentMeta } from '../hooks/useDocumentMeta';
import i18n, { englishEnabled } from '../i18n';
import { rest } from '../lib/api';
import type { LanguageBody } from '../lib/api.generated';
import { ROUTES, type RoutePath } from './manifest';

// The fixed public pages. Job and company pages describe themselves from their data.
const PAGES: Partial<Record<RoutePath, [string, string]>> = {
    '/': ['JobHot — Tìm việc làm nhanh', 'Tìm việc làm phù hợp và ứng tuyển trực tuyến trên JobHot.'],
    '/jobs': ['Việc làm', 'Danh sách việc làm đang tuyển: tìm theo từ khóa, địa điểm và mức lương.'],
    '/companies': ['Công ty', 'Các công ty đang tuyển dụng trên JobHot.'],
    '/about': ['Về JobHot', 'JobHot là gì và hoạt động như thế nào.'],
    '/contact': ['Liên hệ', 'Gửi câu hỏi và góp ý cho JobHot.'],
    '/privacy': ['Chính sách quyền riêng tư', 'Cách JobHot thu thập, sử dụng và bảo vệ dữ liệu cá nhân.'],
    '/terms': ['Điều khoản sử dụng', 'Điều khoản khi sử dụng JobHot.'],
};

export const routeMeta = (pathname: string): DocumentMeta => {
    const route = (Object.keys(ROUTES) as RoutePath[]).find((path) => matchPath(path, pathname));
    if (!route) return {};
    if (ROUTES[route].access !== 'public' || route === '/alerts/unsubscribe') return { noindex: true };
    const page = PAGES[route];
    return page ? { title: i18n.t(page[0]), description: i18n.t(page[1]), path: route } : {};
};

const signedIn = (): boolean => {
    try {
        return Boolean(localStorage.getItem('signedIn'));
    } catch {
        return false;
    }
};

const RouteMeta = () => {
    // FEAT-25: offline shell. Registered from this lazy chunk to keep it out of the first download; production only.
    useEffect(() => {
        if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }, []);
    const { pathname } = useLocation();
    // FEAT-24: tell the server which language to write mails and push notices in.
    const { i18n: current } = useTranslation();
    const onHome = pathname === '/';
    useEffect(() => {
        if (!englishEnabled || !signedIn()) return;
        const language = current.language === 'en' ? 'en' : 'vi';
        void rest('/me/account/language', { method: 'PUT', body: { language } satisfies LanguageBody }).catch(() => {});
    }, [current.language, onHome]);
    // NEW-225: signed out here, so drop this browser's push subscription (the server has already deleted its row on sign-out). The flag is read
    // directly: an import from lib/auth would grow the first download, which is at its budget.
    useEffect(() => {
        try {
            if (localStorage.getItem('signedIn')) return;
        } catch {
            return;
        }
        void navigator.serviceWorker
            ?.getRegistration()
            .then((worker) => worker?.pushManager?.getSubscription())
            .then((subscription) => subscription?.unsubscribe())
            .catch(() => {});
    }, [pathname]);
    useDocumentMeta(routeMeta(pathname));
    return null;
};

export default RouteMeta;
