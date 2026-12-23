import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CategoriesTab from './CategoriesTab';
import { mockFetch, paged, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';

const categories = [{ id: 1, name: 'Công nghệ thông tin', icon: 'code', createdAt: null, jobCount: 3 }];

describe('admin CategoriesTab', () => {
    it('adds a category with the chosen icon', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/categories': paged(categories), 'POST /api/v1/admin/categories': { status: 201, body: { id: 2 } } });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: /Thêm danh mục/ }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.type(within(dialog).getByLabelText(/Tên danh mục/), '  Y tế ');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Chọn biểu tượng Y tế' }));
        await userEvent.click(within(dialog).getByRole('button', { name: 'Thêm danh mục' }));

        await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
        expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ name: 'Y tế', icon: 'heart-pulse' });
    });

    it('sends the default key when no icon is picked, and shows an icon (not text) on each card', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/categories': paged(categories), 'POST /api/v1/admin/categories': { status: 201, body: { id: 2 } } });
        const { container } = renderApp(<CategoriesTab onChanged={() => undefined} />);

        await screen.findByText('Công nghệ thông tin');
        expect(container.querySelector('li svg')).not.toBeNull();

        await userEvent.click(await screen.findByRole('button', { name: /Thêm danh mục/ }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.type(within(dialog).getByLabelText(/Tên danh mục/), 'Khác');
        expect(within(dialog).getByRole('button', { name: 'Chọn biểu tượng Khác' })).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Thêm danh mục' }));

        await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
        expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ name: 'Khác', icon: 'folder' });
    });

    it('opens an old emoji value as the default key, so a save never sends an emoji back', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/categories': paged([{ id: 1, name: 'Cũ', icon: '💻', createdAt: null, jobCount: 0 }]), 'PUT /api/v1/admin/categories/1': { status: 204 } });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sửa danh mục Cũ' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Lưu thay đổi' }));

        await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
        expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ name: 'Cũ', icon: 'folder' });
    });

    it('refuses an empty name without calling the API', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/categories': paged(categories) });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: /Thêm danh mục/ }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Thêm danh mục' }));

        expect(await screen.findByText('Tên danh mục không được để trống.')).toBeInTheDocument();
        expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    });

    it('puts a duplicate-name error on the name field', async () => {
        mockFetch({ 'GET /api/v1/admin/categories': paged(categories), 'PUT /api/v1/admin/categories/1': problem(409, 'Danh mục đã tồn tại.', 'category.name_taken') });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sửa danh mục Công nghệ thông tin' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Lưu thay đổi' }));

        const field = await screen.findByLabelText(/Tên danh mục/);
        await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
        expect(screen.getByText('Danh mục đã tồn tại.')).toBeInTheDocument();
    });

    it('says how many postings lose their category before deleting', async () => {
        mockFetch({ 'GET /api/v1/admin/categories': paged(categories) });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xóa danh mục Công nghệ thông tin' }));

        expect(await screen.findByText(/3 bài đăng thuộc danh mục này sẽ không còn danh mục/)).toBeInTheDocument();
    });

    it('pages the list: asks for the page, shows the total, and Sau asks for the next one', async () => {
        const calls = mockFetch({
            'GET /api/v1/admin/categories': (request) =>
                request.query.get('page') === '2'
                    ? paged([{ id: 16, name: 'Trang hai', icon: 'folder', createdAt: null, jobCount: 0 }], { total: 16, page: 2, pageSize: 15 })
                    : paged(categories, { total: 16, page: 1, pageSize: 15 }),
        });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        expect(await screen.findByText('16 danh mục hiện có')).toBeInTheDocument();
        expect(calls[0]?.query.get('page')).toBe('1');
        expect(calls[0]?.query.get('pageSize')).toBe('15');

        await userEvent.click(screen.getByRole('button', { name: /Sau/ }));
        expect(await screen.findByText('Trang hai')).toBeInTheDocument();
        expect(calls.some((call) => call.query.get('page') === '2')).toBe(true);
    });

    it('steps back a page when the last card of the last page is deleted', async () => {
        const calls = mockFetch({
            'GET /api/v1/admin/categories': (request) =>
                request.query.get('page') === '2'
                    ? paged([{ id: 16, name: 'Trang hai', icon: 'folder', createdAt: null, jobCount: 0 }], { total: 16, page: 2, pageSize: 15 })
                    : paged(categories, { total: 16, page: 1, pageSize: 15 }),
            'DELETE /api/v1/admin/categories/16': { status: 204 },
        });
        renderApp(<CategoriesTab onChanged={() => undefined} />);
        await screen.findByText('Công nghệ thông tin');
        await userEvent.click(screen.getByRole('button', { name: /Sau/ }));
        await userEvent.click(await screen.findByRole('button', { name: 'Xóa danh mục Trang hai' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xóa danh mục' }));

        await waitFor(() => expect(calls.filter((call) => call.method === 'GET' && call.query.get('page') === '1').length).toBeGreaterThan(1));
        expect(await screen.findByText('Công nghệ thông tin')).toBeInTheDocument();
    });
});
