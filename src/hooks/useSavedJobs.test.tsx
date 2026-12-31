import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSession, saveSession } from '../lib/auth';
import useSavedJobs from './useSavedJobs';
import { renderApp } from '../test/render';

const Heart = () => {
    const { isSaved, toggle } = useSavedJobs();
    return (
        <button type="button" aria-pressed={isSaved(5)} onClick={() => void toggle(5)}>
            heart
        </button>
    );
};

/** The saved list is held back until the test releases it; the write answers at once with `status`. */
const stub = (status: number) => {
    let release = () => {};
    const list = new Promise<Response>((resolve) => {
        release = () => resolve(new Response(JSON.stringify({ items: [], page: 1, pageSize: 100, total: 0 })));
    });
    const fetch = vi.fn((_url: string, init?: RequestInit) => (init?.method === 'PUT' ? Promise.resolve(new Response(status === 204 ? null : '{}', { status })) : list));
    vi.stubGlobal('fetch', fetch);
    return () => release();
};

describe('saved heart (BUG-07)', () => {
    beforeEach(() => saveSession({ role: 'user', name: 'An', email: 'an@jobhot.vn' }));
    afterEach(() => {
        clearSession();
        vi.unstubAllGlobals();
    });

    it.each([
        [204, 'true'],
        [500, 'false'],
    ])('a save answered %i before the list arrives leaves the heart pressed=%s', async (status, pressed) => {
        const release = stub(status);
        renderApp(<Heart />);

        await userEvent.click(screen.getByRole('button', { name: 'heart' }));
        release();
        await new Promise((resolve) => setTimeout(resolve, 20));

        await waitFor(() => expect(screen.getByRole('button', { name: 'heart' })).toHaveAttribute('aria-pressed', pressed));
    });
});
