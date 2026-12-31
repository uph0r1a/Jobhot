import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PushToggle from './PushToggle';

const rest = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api', () => ({ rest }));

const subscription = { endpoint: 'https://fcm.googleapis.com/x', unsubscribe: vi.fn(async () => true), toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }) };

const browser = (permission: NotificationPermission) => {
    const requestPermission = vi.fn(async () => 'granted' as const);
    const pushManager = { getSubscription: vi.fn(async () => null), subscribe: vi.fn(async () => subscription) };
    vi.stubGlobal('Notification', { permission, requestPermission });
    vi.stubGlobal('PushManager', class {});
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager }) } });
    rest.mockImplementation(async (path: string) => ({ ok: true, data: path === '/me/push' ? { publicKey: 'AQID' } : null }));
    return { requestPermission, pushManager };
};

afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    rest.mockReset();
});

describe('PushToggle (NEW-225)', () => {
    it('asks for permission only after the button is pressed, then saves the subscription', async () => {
        const { requestPermission } = browser('default');
        render(<PushToggle />);
        const button = await screen.findByRole('button', { name: 'Bật thông báo' });
        expect(requestPermission).not.toHaveBeenCalled();

        await userEvent.click(button);

        await screen.findByRole('button', { name: 'Tắt thông báo' });
        expect(rest).toHaveBeenCalledWith('/me/push/subscription', { method: 'PUT', body: { endpoint: subscription.endpoint, p256dh: 'p', auth: 'a' } });
    });

    it('says when the browser blocks notifications', async () => {
        browser('denied');
        render(<PushToggle />);
        expect(await screen.findByText(/đang bị chặn/)).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows nothing when the server has no keys', async () => {
        browser('default');
        rest.mockResolvedValue({ ok: true, data: { publicKey: null } });
        const { container } = render(<PushToggle />);
        await waitFor(() => expect(rest).toHaveBeenCalled());
        expect(container).toBeEmptyDOMElement();
    });
});
