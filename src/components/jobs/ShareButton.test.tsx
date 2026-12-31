import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast';
import ShareButton from './ShareButton';

const url = 'https://jobhot.example/viec-lam/ke-toan-7?a=1&b=2';

const open = () => {
    render(
        <ToastProvider>
            <ShareButton title="Kế toán" text="Kế toán · ACME" url={url} />
        </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ việc làm' }));
};
const clipboard = (writeText: (text: string) => Promise<void>) => vi.stubGlobal('navigator', { clipboard: { writeText } });

afterEach(() => vi.unstubAllGlobals());

describe('sharing a job (FEAT-17)', () => {
    it('links to Facebook and LinkedIn with the address encoded, in a new tab that cannot reach back', () => {
        clipboard(vi.fn(async () => {}));
        open();

        const facebook = screen.getByRole('link', { name: 'Facebook' });
        expect(facebook).toHaveAttribute('href', `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
        expect(screen.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`);
        expect(facebook).toHaveAttribute('target', '_blank');
        expect(facebook).toHaveAttribute('rel', 'noopener noreferrer');
        expect(screen.queryByRole('button', { name: 'Ứng dụng khác' })).toBeNull();
    });

    it('copies the link, also on the way to Zalo, which takes a pasted link', async () => {
        const writeText = vi.fn(async () => {});
        clipboard(writeText);
        open();

        fireEvent.click(screen.getByRole('button', { name: 'Sao chép liên kết' }));
        expect(await screen.findByText('Đã sao chép liên kết')).toBeInTheDocument();

        const zalo = screen.getByRole('link', { name: 'Zalo' });
        expect(zalo).toHaveAttribute('href', 'https://chat.zalo.me/');
        fireEvent.click(zalo);
        await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
        expect(writeText).toHaveBeenLastCalledWith(url);
    });

    it('says so when the browser refuses to copy, and shows the address to copy by hand', async () => {
        clipboard(vi.fn(async () => Promise.reject(new Error('denied'))));
        open();

        fireEvent.click(screen.getByRole('button', { name: 'Sao chép liên kết' }));

        expect(await screen.findByText(/Không sao chép được/)).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Liên kết việc làm' })).toHaveValue(url);
    });

    it('offers the system share sheet where there is one', async () => {
        const share = vi.fn(async () => {});
        vi.stubGlobal('navigator', { share, clipboard: { writeText: vi.fn() } });
        open();

        fireEvent.click(screen.getByRole('button', { name: 'Ứng dụng khác' }));

        await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Kế toán', text: 'Kế toán · ACME', url }));
    });
});
