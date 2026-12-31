import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '../test/fetchMock';
import Saved from './Saved';

const row = {
    jobId: 1,
    savedAt: null,
    daysLeft: null,
    title: 'Kế toán',
    company: 'ACME',
    location: 'Hà Nội',
    salary: null,
    workType: 'Toàn thời gian',
    level: 'Junior',
    logo: null,
    deadline: null,
    listId: null,
};
const page = (items: object[]) => ({ body: { items, page: 1, pageSize: 20, total: items.length } });
const routes = (over: object = {}) => ({
    'GET /api/v1/me/saved-jobs': (request: { query: URLSearchParams }) => page(request.query.get('list') === '4' ? [] : [row]),
    'GET /api/v1/me/saved-lists': { body: { lists: [{ id: 4, name: 'Ưu tiên', count: 0 }], unsorted: 1 } },
    ...over,
});
const show = () =>
    render(
        <MemoryRouter>
            <Saved />
        </MemoryRouter>,
    );

afterEach(() => vi.unstubAllGlobals());

describe('saved lists (NEW-155)', () => {
    it('shows an empty state for an empty list and a way back', async () => {
        mockFetch(routes());
        show();
        await userEvent.click(await screen.findByRole('button', { name: 'Ưu tiên (0)' }));
        expect(await screen.findByText('Danh sách này đang trống')).toBeTruthy();
        await userEvent.click(screen.getByRole('button', { name: 'Xem tất cả việc đã lưu' }));
        expect(await screen.findByText('Kế toán')).toBeTruthy();
    });

    it('moves a bookmark to a list without unsaving it', async () => {
        const calls = mockFetch(routes({ 'PUT /api/v1/me/saved-lists/jobs/1': { status: 204 } }));
        show();
        await userEvent.selectOptions(await screen.findByRole('combobox', { name: /Danh sách/ }), '4');
        await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ listId: 4 }));
        expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    });

    it('creates a list and shows why a name was refused', async () => {
        mockFetch(routes({ 'POST /api/v1/me/saved-lists': { status: 409, body: { detail: 'Bạn đã có danh sách tên này.' } } }));
        show();
        await userEvent.click(await screen.findByRole('button', { name: 'Tạo danh sách' }));
        await userEvent.type(screen.getByRole('textbox', { name: /Tên danh sách/ }), 'Ưu tiên');
        await userEvent.click(screen.getByRole('button', { name: 'Lưu' }));
        expect(await screen.findByText('Bạn đã có danh sách tên này.')).toBeTruthy();
    });

    it('keeps the saved jobs usable when the lists cannot be read', async () => {
        mockFetch(routes({ 'GET /api/v1/me/saved-lists': { status: 500, body: { detail: 'Máy chủ lỗi' } } }));
        show();
        expect(await screen.findByText('Kế toán')).toBeTruthy();
        expect(await screen.findByText('Máy chủ lỗi')).toBeTruthy();
    });
});
