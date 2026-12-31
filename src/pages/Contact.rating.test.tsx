import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import Contact from './Contact';
import { RATING_WINDOW_MS, readRating, saveRating } from '../lib/ratingSubmission';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

// BUG-36: one browser, one vote a day; sending again replaces it.
describe('site rating resubmission (BUG-36)', () => {
    beforeEach(() => localStorage.clear());

    const star = (n: number) => screen.getByRole('radio', { name: new RegExp(`^${n} sao`) });
    const send = () => screen.getByRole('button', { name: 'Gửi đánh giá' });
    const sentIds = (calls: { body: unknown }[]) => calls.map((call) => (call.body as { submissionId: string }).submissionId);

    it('reuses the id when a send fails and is tried again', async () => {
        let tries = 0;
        const calls = mockFetch({
            'POST /api/v1/ratings': () => (++tries === 1 ? { status: 500, body: {} } : { status: 201 }),
        });
        renderApp(<Contact />);
        await userEvent.click(star(4));
        await userEvent.click(send());
        await userEvent.click(send());
        await screen.findByText(/Bạn đã chấm/);

        const ids = sentIds(calls);
        expect(ids).toHaveLength(2);
        expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(ids[1]).toBe(ids[0]);
    });

    it('shows the rating as given after a reload, and changing it sends the same id', async () => {
        saveRating({ id: '11111111-1111-4111-8111-111111111111', at: Date.now(), rating: 3 });
        const calls = mockFetch({ 'POST /api/v1/ratings': { status: 204 } });
        renderApp(<Contact />);
        expect(screen.getByText(/Bạn đã chấm/)).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Sửa đánh giá' }));
        expect(star(3)).toBeChecked();
        await userEvent.click(star(5));
        await userEvent.click(send());
        await screen.findByText(/Bạn đã chấm/);
        expect(sentIds(calls)).toEqual(['11111111-1111-4111-8111-111111111111']);
    });

    it('starts afresh once a day has passed', () => {
        saveRating({ id: '11111111-1111-4111-8111-111111111111', at: Date.now() - RATING_WINDOW_MS, rating: 3 });
        renderApp(<Contact />);
        expect(screen.queryByText(/Bạn đã chấm/)).not.toBeInTheDocument();
        expect(readRating()).toBeNull();
    });
});
