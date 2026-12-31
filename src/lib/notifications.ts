import i18n from '../i18n';
import { statusOf } from '../components/applications/status';
import type { RoutePath } from '../routes/manifest';
import * as api from './api.generated';

export const notificationList = api.notificationList;

export interface NotificationRow {
    kind: string;
    subject?: string | null | undefined;
    detail?: string | null | undefined;
}

export interface NotificationText {
    title: string;
    body?: string | undefined;
    to: RoutePath;
}

/** Fired after notifications are marked read, so the bell asks for the count again. */
export const NOTIFICATIONS_CHANGED = 'jobhot:notifications';

/** The server stores facts (FEAT-16); the sentences are here. A kind this build does not know still shows, and leads nowhere in particular. */
export const describeNotification = ({ kind, subject, detail }: NotificationRow): NotificationText => {
    const job = subject ?? '';
    const t = i18n.t.bind(i18n);

    switch (kind) {
        case 'welcome':
            return { title: t('Chào mừng bạn đến với JobHot'), body: t('Tài khoản của bạn đã sẵn sàng.'), to: '/jobs' };
        case 'application.received':
            return { title: t('Đã gửi đơn ứng tuyển “{{job}}”', { job }), body: detail ? t('Đơn đã được gửi tới {{company}}.', { company: detail }) : undefined, to: '/applications' };
        case 'application.new':
            return { title: t('Có ứng viên mới cho tin “{{job}}”', { job }), to: '/employer' };
        case 'application.status':
            return { title: t('Đơn ứng tuyển “{{job}}” có cập nhật', { job }), body: t('Trạng thái: {{status}}.', { status: t(statusOf(detail ?? '').label) }), to: '/applications' };
        case 'deadline.soon':
            return { title: i18n.t('Việc đã lưu “{{job}}” còn {{days}} ngày', { job: subject ?? '', days: detail }), to: '/saved' };
        case 'application.stale':
            return { title: i18n.t('Đơn ứng tuyển “{{job}}” đang chờ bạn xem', { job: subject ?? '' }), to: '/employer' };
        case 'job.closed':
            return {
                title: t('Tin “{{job}}” đã đóng', { job }),
                body: detail ? t('{{company}} không còn nhận hồ sơ cho tin này. Đơn của bạn vẫn được lưu.', { company: detail }) : undefined,
                to: '/applications',
            };
        case 'job.approved':
            return { title: t('Tin “{{job}}” đã được duyệt', { job }), body: t('Tin đang hiển thị trên JobHot.'), to: '/employer' };
        case 'job.rejected':
            return { title: t('Tin “{{job}}” chưa được duyệt', { job }), body: detail ? t('Lý do: {{reason}}', { reason: detail }) : undefined, to: '/employer' };
        default:
            return { title: t('Bạn có thông báo mới'), to: '/notifications' };
    }
};
