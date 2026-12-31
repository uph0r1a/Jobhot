import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSession, getSession, saveSession } from '../../lib/auth';
import SessionWatcher from './SessionWatcher';

afterEach(() => {
    clearSession();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('identity is read again (NEW-18)', () => {
    it('takes the new name from /me when the person comes back to the tab', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const user = { id: 1, name: 'Tên mới', email: 'moi@b.co', role: 'user', industry: null, company: null, avatar: null };
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: RequestInfo | URL) => (String(url).endsWith('/me') ? Response.json(user) : new Response(null, { status: 204 }))),
        );
        saveSession({ role: 'user', name: 'Tên cũ', email: 'cu@b.co' });
        render(
            <MemoryRouter>
                <SessionWatcher />
            </MemoryRouter>,
        );

        await act(() => vi.advanceTimersByTimeAsync(61_000));
        act(() => void document.dispatchEvent(new Event('visibilitychange')));

        await vi.waitFor(() => expect(getSession().name).toBe('Tên mới'));
        expect(getSession().email).toBe('moi@b.co');
    });
});
