import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CategoriesTab from './CategoriesTab';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';

const categories = [{ id: 1, name: 'Công nghệ thông tin', icon: '💻', createdAt: null, jobCount: 3 }];

describe('admin CategoriesTab', () => {
    it('adds a category with the chosen icon', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/categories': { body: categories }, 'POST /api/v1/admin/categories': { status: 201, body: { id: 2 } } });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: /Thêm danh mục/ }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.type(within(dialog).getByLabelText(/Tên danh mục/), '  Y tế ');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Chọn biểu tượng 🏥' }));
        await userEvent.click(within(dialog).getByRole('button', { name: 'Thêm danh mục' }));

        await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
        expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ name: 'Y tế', icon: '🏥' });
    });

    it('refuses an empty name without calling the API', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/categories': { body: categories } });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: /Thêm danh mục/ }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Thêm danh mục' }));

        expect(await screen.findByText('Tên danh mục không được để trống.')).toBeInTheDocument();
        expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    });

    it('puts a duplicate-name error on the name field', async () => {
        mockFetch({ 'GET /api/v1/admin/categories': { body: categories }, 'PUT /api/v1/admin/categories/1': problem(409, 'Danh mục đã tồn tại.', 'category.name_taken') });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sửa danh mục Công nghệ thông tin' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Lưu thay đổi' }));

        const field = await screen.findByLabelText(/Tên danh mục/);
        await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
        expect(screen.getByText('Danh mục đã tồn tại.')).toBeInTheDocument();
    });

    it('says how many postings lose their category before deleting', async () => {
        mockFetch({ 'GET /api/v1/admin/categories': { body: categories } });
        renderApp(<CategoriesTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xóa danh mục Công nghệ thông tin' }));

        expect(await screen.findByText(/3 bài đăng thuộc danh mục này sẽ không còn danh mục/)).toBeInTheDocument();
    });
});
