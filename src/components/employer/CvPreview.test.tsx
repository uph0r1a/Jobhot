import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CvPreview from './CvPreview';
import { renderApp } from '../../test/render';

const reply = (type: string) => vi.fn().mockResolvedValue(new Response('%PDF-1.4', { headers: { 'Content-Type': type } }));
const create = vi.fn(() => 'blob:cv');
const revoke = vi.fn();

beforeEach(() => {
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
    create.mockClear();
    revoke.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('CvPreview', () => {
    it('frames a PDF and releases it when hidden', async () => {
        vi.stubGlobal('fetch', reply('application/pdf'));
        renderApp(<CvPreview applicationId={5} />);
        await userEvent.click(screen.getByRole('button', { name: 'Xem trước CV' }));
        expect(await screen.findByTitle('Xem trước CV')).toHaveAttribute('src', 'blob:cv');
        await userEvent.click(screen.getByRole('button', { name: 'Ẩn CV' }));
        expect(screen.queryByTitle('Xem trước CV')).not.toBeInTheDocument();
        expect(revoke).toHaveBeenCalledWith('blob:cv');
    });

    it.each(['text/html', 'application/msword'])('never frames %s', async (type) => {
        vi.stubGlobal('fetch', reply(type));
        renderApp(<CvPreview applicationId={5} />);
        await userEvent.click(screen.getByRole('button', { name: 'Xem trước CV' }));
        expect(await screen.findByText(/Chỉ xem trước được CV dạng PDF/)).toBeInTheDocument();
        expect(create).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByTitle('Xem trước CV')).not.toBeInTheDocument());
    });
});
