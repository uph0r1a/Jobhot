import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, problem } from '../../test/fetchMock';
import BillingTab from './BillingTab';

const view = {
    name: 'An',
    company: 'Ánh Dương',
    ready: true,
    plan: 'Free',
    expires: null as string | null,
    left: 0,
    jobs: [{ id: 7, title: 'Kế toán', location: 'Hà Nội', until: null }],
    history: [],
};
const paid = { ...view, plan: 'Pro', expires: '2027-01-20T00:00:00Z', left: 3 };

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('BillingTab', () => {
    it('starts a yearly checkout and goes to the address the API returns', async () => {
        const calls = mockFetch({ 'GET /api/v1/billing': { body: view }, 'POST /api/v1/billing/purchase': { body: { url: 'https://checkout.stripe.test/s' } } });
        const assign = vi.fn();
        vi.stubGlobal('location', { ...window.location, assign });
        const user = userEvent.setup();
        render(<BillingTab returned={null} />);

        await user.click(await screen.findByRole('button', { name: /Theo năm/ }));
        await user.click(screen.getByRole('button', { name: 'Mua gói Pro' }));
        await user.click(screen.getByRole('button', { name: 'Tiếp tục tới Stripe' }));

        expect(calls.at(-1)?.body).toEqual({ plan: 'Pro', months: 12 });
        expect(assign).toHaveBeenCalledWith('https://checkout.stripe.test/s');
    });

    it('spends a credit on a job and reads the account again', async () => {
        const calls = mockFetch({ 'GET /api/v1/billing': { body: paid }, 'POST /api/v1/billing/feature': { status: 204 } });
        const user = userEvent.setup();
        render(<BillingTab returned={null} />);

        await user.click(await screen.findByRole('button', { name: 'Làm nổi bật: Kế toán' }));
        await user.click(screen.getByRole('button', { name: 'Dùng 1 lượt' }));

        expect(await screen.findByText(/đã được làm nổi bật/)).toBeInTheDocument();
        expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
        expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ job: 7 });
    });

    it('shows why the API refused', async () => {
        mockFetch({ 'GET /api/v1/billing': { body: paid }, 'POST /api/v1/billing/feature': problem(409, 'Bạn đã dùng hết lượt nổi bật.', 'billing.no_credits') });
        const user = userEvent.setup();
        render(<BillingTab returned={null} />);

        await user.click(await screen.findByRole('button', { name: 'Làm nổi bật: Kế toán' }));
        await user.click(screen.getByRole('button', { name: 'Dùng 1 lượt' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('Bạn đã dùng hết lượt nổi bật.');
    });

    it('cannot buy while payments are not configured', async () => {
        mockFetch({ 'GET /api/v1/billing': { body: { ...view, ready: false } } });
        render(<BillingTab returned={null} />);

        expect(await screen.findByRole('button', { name: 'Mua gói Pro' })).toBeDisabled();
    });

    it('keeps looking for the plan after the return from Stripe', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        let reads = 0;
        mockFetch({ 'GET /api/v1/billing': () => ({ body: (reads += 1) > 1 ? paid : view }) });
        render(<BillingTab returned="return" />);

        expect(await screen.findByText(/Đang chờ xác nhận/)).toBeInTheDocument();
        await vi.advanceTimersByTimeAsync(2600);
        expect(await screen.findByText(/Thanh toán đã được xác minh/)).toBeInTheDocument();
    });
});
