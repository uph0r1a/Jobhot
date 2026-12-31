import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConsentNotice from './ConsentNotice';
import { clearSession, saveSession } from '../../lib/auth';
import { LEGAL_VERSION } from '../../lib/legal';

const sent: [string, unknown][] = [];
const serve = (required: boolean) =>
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            sent.push([String(url).replace(/^.*\/api\/v1/, ''), init?.body ? JSON.parse(String(init.body)) : undefined]);
            return init?.method === 'POST'
                ? new Response(null, { status: 204 })
                : new Response(JSON.stringify({ required, version: LEGAL_VERSION }), { headers: { 'Content-Type': 'application/json' } });
        }),
    );

beforeEach(() => saveSession({ role: 'user', name: 'An', email: 'an@jobhot.vn' }));
afterEach(() => {
    sent.length = 0;
    clearSession();
    vi.unstubAllGlobals();
});

describe('SEC-20 consent for accounts without a record', () => {
    it('needs a tick before it records anything, then goes away', async () => {
        serve(true);
        const user = userEvent.setup();
        render(<ConsentNotice />, { wrapper: MemoryRouter });

        const button = await screen.findByRole('button', { name: 'Đồng ý' });
        expect(screen.getByRole('checkbox')).not.toBeChecked();
        expect(button).toBeDisabled();
        await user.click(screen.getByRole('checkbox'));
        await user.click(button);

        await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
        expect(sent.at(-1)).toEqual(['/me/consent', { version: LEGAL_VERSION }]);
    });

    it('shows nothing to an account that has agreed', async () => {
        serve(false);
        render(<ConsentNotice />, { wrapper: MemoryRouter });

        await waitFor(() => expect(sent).toHaveLength(1));
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });
});
