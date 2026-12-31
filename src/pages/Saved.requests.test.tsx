import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '../test/fetchMock';
import { saveSession } from '../lib/auth';
import AppProviders from '../providers/AppProviders';
import Saved from './Saved';

const row = (jobId: number) => ({
    jobId,
    savedAt: null,
    daysLeft: null,
    title: `Việc ${jobId}`,
    company: 'ACME',
    location: 'Hà Nội',
    salary: null,
    workType: 'Toàn thời gian',
    level: 'Junior',
    logo: null,
    deadline: null,
    listId: null,
});
const page = (ids: number[]) => ({ body: { items: ids.map(row), page: 1, pageSize: 20, total: ids.length } });
const lists = { body: { lists: [], unsorted: 1 } };
const show = () =>
    render(
        <MemoryRouter>
            <AppProviders>
                <Saved />
            </AppProviders>
        </MemoryRouter>,
    );
const unsave = (id: number) => userEvent.click(screen.getByRole('button', { name: `Bỏ lưu: Việc ${id}` }));

afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
});

describe('Saved — one source for the list and the bookmarks (NEW-156)', () => {
    it('reads the saved jobs once when a signed-in seeker opens the page', async () => {
        saveSession({ role: 'user' });
        const calls = mockFetch({ 'GET /api/v1/me/saved-jobs': page([1, 2]), 'GET /api/v1/me/saved-lists': lists });
        show();
        await screen.findByText('Việc 2');

        expect(calls.filter((call) => call.path === '/api/v1/me/saved-jobs')).toHaveLength(1);
    });

    it('removes a bookmark with DELETE, showing the heart empty until the answer and full again if it fails', async () => {
        saveSession({ role: 'user' });
        let fail: (() => void) | undefined;
        const calls = mockFetch({ 'GET /api/v1/me/saved-jobs': page([1]), 'GET /api/v1/me/saved-lists': lists });
        const answer = globalThis.fetch;
        vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method !== 'DELETE') return answer(input, init);
            calls.push({ method: 'DELETE', path: String(input), query: new URLSearchParams(), body: undefined, headers: new Headers(), credentials: undefined });
            return new Promise<Response>((resolve) => {
                fail = () => resolve(new Response('{"detail":"Máy chủ lỗi"}', { status: 500 }));
            });
        });
        show();
        await screen.findByText('Việc 1');

        await unsave(1);
        expect(screen.getByRole('button', { name: 'Lưu việc làm: Việc 1' })).toHaveAttribute('aria-pressed', 'false');
        expect(calls.filter((call) => call.method !== 'GET').map((call) => call.method)).toEqual(['DELETE']);

        fail?.();
        expect(await screen.findByRole('button', { name: 'Bỏ lưu: Việc 1' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('does not bring a removed job back when an older refill answers last', async () => {
        saveSession({ role: 'user' });
        mockFetch({ 'GET /api/v1/me/saved-lists': lists, 'DELETE /api/v1/me/saved-jobs/1': { status: 204 }, 'DELETE /api/v1/me/saved-jobs/2': { status: 204 } });
        const answer = globalThis.fetch;
        const held: ((ids: number[]) => void)[] = [];
        let first = true;
        vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
            if (!String(input).includes('/me/saved-jobs?')) return answer(input, init);
            const reply = (ids: number[]) => new Response(JSON.stringify(page(ids).body), { headers: { 'Content-Type': 'application/json' } });
            if (first) {
                first = false;
                return Promise.resolve(reply([1, 2, 3]));
            }
            return new Promise<Response>((resolve) => held.push((ids) => resolve(reply(ids))));
        });
        show();
        await screen.findByText('Việc 3');

        await unsave(1);
        await waitFor(() => expect(held).toHaveLength(1));
        await unsave(2);
        await waitFor(() => expect(held).toHaveLength(2));
        held[1]?.([3]);
        await waitFor(() => expect(screen.queryByText('Việc 2')).not.toBeInTheDocument());
        held[0]?.([2, 3]);
        await new Promise((done) => setTimeout(done, 20));

        expect(screen.queryByText('Việc 2')).not.toBeInTheDocument();
        expect(screen.getByText('Việc 3')).toBeInTheDocument();
    });
});
