import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ApplyDialog from './ApplyDialog';

const profile = (cvName: string | null) => ({
    id: 1,
    fullName: 'A',
    email: 'a@b.co',
    phone: null,
    dob: null,
    gender: null,
    address: null,
    position: null,
    experience: null,
    skills: null,
    industry: null,
    bio: null,
    education: null,
    avatar: null,
    cvName,
});
const answer = (cvName: string | null) => vi.fn(async (url: RequestInfo | URL) => (String(url).includes('/me/profile') ? Response.json(profile(cvName)) : new Response(null, { status: 201 })));

afterEach(() => vi.unstubAllGlobals());

const open = (onApplied = vi.fn()) => render(<ApplyDialog jobId={3} title="Dev" requiresCv onClose={() => {}} onApplied={onApplied} />);

describe('apply dialog (FEAT-04)', () => {
    it('blocks a job that needs a CV when there is none', async () => {
        vi.stubGlobal('fetch', answer(null));
        open();
        expect(await screen.findByText(/yêu cầu CV/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Gửi đơn ứng tuyển' })).toBeDisabled();
    });

    it('sends the cover letter and confirms which CV went with it', async () => {
        const fetch = answer('cv.pdf');
        vi.stubGlobal('fetch', fetch);
        const applied = vi.fn();
        open(applied);
        await screen.findByText('CV hiện có: cv.pdf');
        fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Xin chào ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Gửi đơn ứng tuyển' }));
        await waitFor(() => expect(applied).toHaveBeenCalledWith(expect.stringContaining('cv.pdf và thư giới thiệu')));
        expect(JSON.stringify(fetch.mock.calls)).toContain('Xin chào');
    });
});
