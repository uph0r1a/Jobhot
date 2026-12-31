import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Account from './Account';
import { mockFetch, problem } from '../test/fetchMock';
import { renderApp } from '../test/render';
import { profileDto } from '../test/dto';

const profile = profileDto({ fullName: 'Nguyễn Văn An' });
const cv = () => new File(['%PDF-1.4 test'], 'CV An.pdf', { type: 'application/pdf' });

const choose = async (file: File) => userEvent.upload(await screen.findByLabelText('Chọn file CV'), file);
const save = () => userEvent.click(screen.getByRole('button', { name: /Lưu/ }));

describe('Account CV upload (API-06)', () => {
    it('uploads the CV as a file first, then saves the profile as JSON without it', async () => {
        const calls = mockFetch({
            'GET /api/v1/me/profile': { body: profile },
            'PUT /api/v1/me/cv': { body: { ...profile, cvName: 'CV An.pdf' } },
            'PUT /api/v1/me/profile': { body: { ...profile, cvName: 'CV An.pdf' } },
        });
        renderApp(<Account />);
        await choose(cv());
        await save();
        await waitFor(() => expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(['GET /api/v1/me/profile', 'PUT /api/v1/me/cv', 'PUT /api/v1/me/profile']));

        const upload = calls[1]!;
        const file = (upload.body as FormData).get('file') as File;
        expect(file.name).toBe('CV An.pdf');
        expect(upload.headers.get('Content-Type')).toBeNull(); // the browser must write the multipart boundary itself
        expect(upload.headers.get('X-JobHot-Client')).toBe('web');
        expect(calls[2]!.body).not.toHaveProperty('cv');
        expect(calls[2]!.body).not.toHaveProperty('cvName');
    });

    it('shows why a CV was refused and does not save the rest', async () => {
        const calls = mockFetch({
            'GET /api/v1/me/profile': { body: profile },
            'PUT /api/v1/me/cv': problem(400, 'CV phải là tệp PDF, DOC hoặc DOCX.', 'profile.cv_invalid'),
        });
        renderApp(<Account />);
        await choose(cv());
        await save();
        expect(await screen.findByText('CV phải là tệp PDF, DOC hoặc DOCX.')).toBeInTheDocument();
        expect(calls).toHaveLength(2);
    });
});

describe('Account empty profile fields (BUG-19)', () => {
    it('saves nothing the person did not choose', async () => {
        const calls = mockFetch({ 'GET /api/v1/me/profile': { body: profile }, 'PUT /api/v1/me/profile': { body: profile } });
        renderApp(<Account />);
        await screen.findByRole('button', { name: /Lưu/ });
        await save();
        await waitFor(() => expect(calls).toHaveLength(2));
        expect(calls[1]!.body).toMatchObject({ gender: '', experience: '', industry: '' });
    });

    it('shows the error and no form when the profile cannot be loaded', async () => {
        mockFetch({ 'GET /api/v1/me/profile': problem(500, 'Máy chủ gặp lỗi.', 'server_error') });
        renderApp(<Account />);
        expect(await screen.findByText('Máy chủ gặp lỗi.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Lưu/ })).toBeNull();
    });
});
