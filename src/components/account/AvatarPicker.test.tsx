import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AvatarPicker from './AvatarPicker';

afterEach(() => vi.unstubAllGlobals());

describe('avatar on the profile page (BUG-20)', () => {
    it('uploads the chosen photo to the avatar route', async () => {
        const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response('{}', { status: 500 })));
        vi.stubGlobal('fetch', fetch);
        render(<AvatarPicker />);

        await userEvent.upload(screen.getByLabelText('Đổi ảnh đại diện'), new File(['x'], 'me.png', { type: 'image/png' }));

        await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        const [url, init] = fetch.mock.calls.at(-1)!;
        expect(url).toContain('/me/avatar');
        expect(init?.method).toBe('PUT');
    });

    it('refuses a photo over 2 MB without sending it', async () => {
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        render(<AvatarPicker />);

        await userEvent.upload(screen.getByLabelText('Đổi ảnh đại diện'), new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }));

        expect(screen.getByRole('alert')).toHaveTextContent('2 MB');
        expect(fetch).not.toHaveBeenCalled();
    });
});
