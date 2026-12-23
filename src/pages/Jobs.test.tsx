import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import { mockFetch } from '../test/fetchMock';
import Jobs from './Jobs';

const Query = () => <output data-testid="query">{useLocation().search}</output>;
const mount = async (query = '') => {
    const calls = mockFetch({
        'GET /api/v1/jobs': { body: { items: ['Thiết kế | UX', 'Marketing', 'IT'].map((categoryName, id) => ({ id: id + 1, categoryName, title: `Role ${id}`, company: 'Studio' })), total: 3 } },
    });
    render(
        <MemoryRouter initialEntries={['/jobs' + query]}>
            <AppProviders>
                <Jobs />
                <Query />
            </AppProviders>
        </MemoryRouter>,
    );
    await screen.findByText('Role 1');
    return calls;
};
const userSheet = async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Lọc/ }));
    const dialog = screen.getByRole('dialog');
    return { user, dialog, sheet: within(dialog) };
};
it.each(['close', 'escape'])('discards pending facets and location on %s', async (action) => {
    const calls = await mount();
    const { user, dialog, sheet } = await userSheet();
    await user.click(sheet.getByLabelText('IT'));
    await user.type(sheet.getByLabelText('Địa điểm'), 'Huế');
    await user.tab();
    if (action === 'close') await user.click(sheet.getByLabelText('Đóng'));
    else fireEvent(dialog, new Event('cancel'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('query')).toBeEmptyDOMElement();
    expect(calls).toHaveLength(1);
    expect(screen.getByText('Role 1')).toBeInTheDocument();
});
it('applies a literal pipe and Unicode as one facet, and clears only on confirmation', async () => {
    await mount();
    const { user, sheet } = await userSheet();
    await user.click(sheet.getByLabelText('Thiết kế | UX'));
    await user.click(sheet.getByRole('button', { name: /Áp dụng/ }));
    expect(screen.getByText('Role 0')).toBeInTheDocument();
    expect(screen.queryByText('Role 1')).toBeNull();
    expect(new URLSearchParams(screen.getByTestId('query').textContent ?? '').getAll('category[]')).toEqual(['Thiết kế | UX']);
    const next = await userSheet();
    await user.click(next.sheet.getByText('Xóa tất cả'));
    expect(screen.queryByText('Role 1')).toBeNull();
    await user.click(next.sheet.getByRole('button', { name: /Áp dụng/ }));
    expect(screen.getByText('Role 1')).toBeInTheDocument();
});
it.each(['?category=IT%7CMarketing', '?category%5B%5D=IT&category%5B%5D=Marketing&category%5B%5D=IT'])('reads existing and repeated values: %s', async (query) => {
    await mount(query);
    expect(screen.queryByText('Role 0')).toBeNull();
    expect(screen.getByText('Role 2')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Bỏ lọc IT')).toHaveLength(1);
});
it('keeps the newest results if an earlier request finishes last', async () => {
    await mount();
    const user = userEvent.setup();
    const response = (title: string) => Response.json({ items: [{ id: 10, title, company: 'Studio' }], total: 1 });
    let resolveOld!: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => {
        resolveOld = resolve;
    });
    vi.mocked(fetch).mockReturnValueOnce(pending).mockResolvedValueOnce(response('Latest result'));
    const field = screen.getByPlaceholderText('Vị trí, kỹ năng, công ty');
    await user.type(field, 'Data{Enter}');
    await user.type(field, ' Analyst{Enter}');
    await screen.findByText('Latest result');
    await act(async () => {
        resolveOld(response('Stale result'));
        await pending;
    });
    expect(screen.queryByText('Stale result')).toBeNull();
    expect(screen.getByText('Latest result')).toBeInTheDocument();
});

it('says nothing about a count when the list could not be loaded, and shows one when it could', async () => {
    mockFetch({ 'GET /api/v1/jobs': { status: 500, body: {} } });
    const { unmount } = render(
        <MemoryRouter initialEntries={['/jobs']}>
            <AppProviders>
                <Jobs />
            </AppProviders>
        </MemoryRouter>,
    );
    await screen.findByRole('button', { name: /Thử lại/ });
    expect(screen.queryByText(/kết quả$/)).not.toBeInTheDocument();
    unmount();

    await mount();
    expect(screen.getByText('3 kết quả')).toBeInTheDocument();
});
