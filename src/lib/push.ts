import i18n from '../i18n';
import { rest } from './api';

/** NEW-225: this browser's web push subscription. Nothing here runs, and no permission is asked, until a component calls it. */

const registration = async (): Promise<ServiceWorkerRegistration | null> =>
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? ((await navigator.serviceWorker.getRegistration()) ?? null) : null;

const toBytes = (base64url: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export type PushState = { status: 'unavailable' } | { status: 'blocked' } | { status: 'off' | 'on'; key: string };

/** Unavailable when the browser cannot, the service worker is not registered, or the server has no keys. */
export const readPushState = async (): Promise<PushState> => {
    const worker = await registration();
    if (!worker) return { status: 'unavailable' };
    const answer = await rest<{ publicKey: string | null }>('/me/push');
    const key = answer.ok ? answer.data?.publicKey : null;
    if (!key) return { status: 'unavailable' };
    if (Notification.permission === 'denied') return { status: 'blocked' };

    const subscription = await worker.pushManager.getSubscription();
    if (!subscription) return { status: 'off', key };
    // Also moves the subscription to this sign-in; false when it belongs to another account.
    const check = await rest<{ subscribed: boolean }>('/me/push/subscription/check', { method: 'POST', body: { endpoint: subscription.endpoint } });
    return { status: check.ok && check.data?.subscribed ? 'on' : 'off', key };
};

/** Call straight from a click: Safari only shows the permission question then. Returns a message when it could not be turned on. */
export const enablePush = async (key: string): Promise<string | null> => {
    if ((await Notification.requestPermission()) !== 'granted') return i18n.t('Trình duyệt chưa cho phép thông báo.');
    try {
        const worker = await registration();
        if (!worker) return i18n.t('Trình duyệt này không hỗ trợ thông báo.');
        // A subscription left by another account or an old server key is replaced.
        await (await worker.pushManager.getSubscription())?.unsubscribe();
        const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
        const { keys } = subscription.toJSON();
        const saved = await rest('/me/push/subscription', { method: 'PUT', body: { endpoint: subscription.endpoint, p256dh: keys?.p256dh, auth: keys?.auth } });
        if (saved.ok) return null;
        await subscription.unsubscribe();
        return saved.message || i18n.t('Không bật được thông báo.');
    } catch {
        return i18n.t('Không bật được thông báo. Hãy thử lại.');
    }
};

export const disablePush = async (): Promise<void> => {
    const subscription = await (await registration())?.pushManager.getSubscription();
    if (!subscription) return;
    await rest('/me/push/subscription/delete', { method: 'POST', body: { endpoint: subscription.endpoint } });
    await subscription.unsubscribe();
};
