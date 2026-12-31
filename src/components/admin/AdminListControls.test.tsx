import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { ToastProvider } from '../ui/Toast';
import AuditTab from './AuditTab';
import CategoriesTab from './CategoriesTab';
import MessagesTab from './MessagesTab';
import RatingsTab from './RatingsTab';
import { mockFetch } from '../../test/fetchMock';

const empty = { body: { items: [], page: 1, pageSize: 20, total: 0 } };

const open = (path: string, tab: ReactElement) => {
    const calls = mockFetch({ [`GET /api/v1/admin/${path}`]: empty, 'GET /api/v1/admin/ratings/summary': { body: { count: 0, average: 0, distribution: [0, 0, 0, 0, 0] } } });
    render(<ToastProvider>{tab}</ToastProvider>);
    return (key: string) =>
        calls
            .filter((c) => c.path === `/api/v1/admin/${path}`)
            .at(-1)
            ?.query.get(key);
};

describe('admin list sort and search (UI-13)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each([
        ['messages', <MessagesTab key="m" />, 'name'],
        ['ratings', <RatingsTab key="r" />, '-rating'],
        ['categories', <CategoriesTab key="c" onChanged={() => {}} />, '-jobs'],
    ] as const)('%s sends the chosen sort to the server', async (path, tab, value) => {
        const last = open(path, tab);
        await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sắp xếp' }), value);
        await waitFor(() => expect(last('sort')).toBe(value));
    });

    it('categories are searched on the server', async () => {
        const last = open('categories', <CategoriesTab onChanged={() => {}} />);
        await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm danh mục' }), 'kế toán');
        await waitFor(() => expect(last('search')).toBe('kế toán'));
    });

    it('the audit log is searched on the server', async () => {
        const last = open('audit-log', <AuditTab />);
        await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm trong nhật ký' }), 'lan');
        await waitFor(() => expect(last('search')).toBe('lan'));
    });
});
