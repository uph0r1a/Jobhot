import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import JobDetail from './JobDetail';
import { jobDto } from '../test/dto';

/** NEW-39: each request for a job is answered only when the test says so, so the answers can arrive out of order. */
const holdJobRequests = () => {
    const held = new Map<string, { signal: AbortSignal | null | undefined; answer: (status: number, body: unknown) => Promise<void> }>();

    vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
            const id = /\/api\/v1\/jobs\/(\d+)$/.exec(new URL(String(input), 'http://localhost').pathname)?.[1];
            if (!id) return Promise.resolve(new Response('{}', { status: 404 }));
            // The signal is recorded but not obeyed: an answer that was already on its way must be ignored too.
            return new Promise<Response>((resolve) => {
                held.set(id, {
                    signal: init?.signal,
                    answer: (status, body) =>
                        act(async () => {
                            resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
                            await new Promise((done) => setTimeout(done));
                        }),
                });
            });
        }),
    );

    return held;
};

const detail = (id: number, title: string) => ({ job: jobDto({ id, title, company: 'Công ty A' }), relatedJobs: [] });

const openFirstThenSecond = async () => {
    const held = holdJobRequests();
    render(
        <MemoryRouter initialEntries={['/jobs/1']}>
            <AppProviders>
                <Link to="/jobs/2">sang việc 2</Link>
                <Routes>
                    <Route path="/jobs/:id" element={<JobDetail />} />
                    <Route path="/viec-lam/:slug" element={<JobDetail />} />
                </Routes>
            </AppProviders>
        </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'sang việc 2' }));
    return { first: held.get('1')!, second: held.get('2')! };
};

describe('JobDetail — answers that arrive out of order (NEW-39)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        localStorage.clear();
    });

    it('aborts the request of the job that was left', async () => {
        const { first, second } = await openFirstThenSecond();

        expect(first.signal?.aborted).toBe(true);
        expect(second.signal?.aborted).toBe(false);
    });

    it('keeps the newer job when the older answer arrives last', async () => {
        const { first, second } = await openFirstThenSecond();

        await second.answer(200, detail(2, 'Việc thứ hai'));
        await first.answer(200, detail(1, 'Việc thứ nhất'));

        expect(screen.getByRole('heading', { level: 1, name: 'Việc thứ hai' })).toBeInTheDocument();
        expect(screen.queryByText('Việc thứ nhất')).not.toBeInTheDocument();
    });

    it('does not replace the newer job with the older one’s error', async () => {
        const { first, second } = await openFirstThenSecond();

        await second.answer(200, detail(2, 'Việc thứ hai'));
        await first.answer(404, { code: 'job.not_found', detail: 'x', status: 404 });

        expect(screen.getByRole('heading', { level: 1, name: 'Việc thứ hai' })).toBeInTheDocument();
    });

    it('waits for the newer job when only the older answer has arrived', async () => {
        const { first } = await openFirstThenSecond();

        await first.answer(200, detail(1, 'Việc thứ nhất'));

        expect(screen.getByRole('status', { name: 'Đang tải việc làm' })).toBeInTheDocument();
        expect(screen.queryByText('Việc thứ nhất')).not.toBeInTheDocument();
    });
});
