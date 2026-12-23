import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ClipboardList, LayoutDashboard, MessageSquare, Star, Users, FolderTree, ScrollText } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import DashboardShell, { BOTTOM_NAV_SLOTS, type DashboardTab } from './DashboardShell';

const FIVE: DashboardTab[] = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'jobs', label: 'Quản lý tin đăng', shortLabel: 'Tin đăng', icon: ClipboardList },
    { id: 'candidates', label: 'Quản lý ứng viên', shortLabel: 'Ứng viên', icon: Users },
    { id: 'messages', label: 'Tin nhắn', icon: MessageSquare },
    { id: 'company', label: 'Thông tin công ty', shortLabel: 'Công ty', icon: Star },
];
const SEVEN: DashboardTab[] = [...FIVE, { id: 'categories', label: 'Quản lý danh mục', shortLabel: 'Danh mục', icon: FolderTree }, { id: 'audit', label: 'Nhật ký', icon: ScrollText }];

const setup = (tabs: DashboardTab[], activeTab = 'overview') => {
    const onTab = vi.fn();
    const onLogout = vi.fn();
    render(
        <MemoryRouter>
            <DashboardShell portal="Nhà tuyển dụng" tabs={tabs} activeTab={activeTab} onTab={onTab} userName="Cty A" userSub="a@example.com" onLogout={onLogout}>
                <p>nội dung</p>
            </DashboardShell>
        </MemoryRouter>,
    );
    return { onTab, onLogout, phone: screen.getByRole('navigation', { name: 'Nhà tuyển dụng (điện thoại)' }) };
};

describe('DashboardShell phone navigation (UI-06)', () => {
    it('shows every section in the bottom bar when there are no more than five, with the short label, and no "Khác" button', async () => {
        expect(BOTTOM_NAV_SLOTS).toBe(5);
        const { phone, onTab } = setup(FIVE);

        expect(within(phone).getAllByRole('button')).toHaveLength(5);
        expect(within(phone).getByRole('button', { name: 'Ứng viên' })).toBeInTheDocument();
        expect(within(phone).queryByRole('button', { name: 'Khác' })).toBeNull();

        await userEvent.click(within(phone).getByRole('button', { name: 'Công ty' }));
        expect(onTab).toHaveBeenCalledWith('company');
    });

    it('marks the open section with aria-current', () => {
        const { phone } = setup(FIVE, 'jobs');

        expect(within(phone).getByRole('button', { name: 'Tin đăng' })).toHaveAttribute('aria-current', 'page');
        expect(within(phone).getByRole('button', { name: 'Tổng quan' })).not.toHaveAttribute('aria-current');
    });

    it('with more than five sections keeps four and puts the rest in a sheet opened by "Khác"', async () => {
        const { phone, onTab } = setup(SEVEN);

        expect(within(phone).getAllByRole('button')).toHaveLength(5);
        expect(within(phone).queryByRole('button', { name: 'Danh mục' })).toBeNull();

        await userEvent.click(within(phone).getByRole('button', { name: 'Khác' }));
        const sheet = screen.getByRole('dialog', { name: 'Các mục khác' });
        expect(
            within(sheet)
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(expect.arrayContaining(['Thông tin công ty', 'Quản lý danh mục', 'Nhật ký']));

        await userEvent.click(within(sheet).getByRole('button', { name: 'Nhật ký' }));
        expect(onTab).toHaveBeenCalledWith('audit');
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('highlights "Khác" when the open section is one of the hidden ones', () => {
        const { phone } = setup(SEVEN, 'audit');

        expect(within(phone).getByRole('button', { name: 'Khác' }).className).toContain('font-bold');
        expect(within(phone).getByRole('button', { name: 'Tổng quan' }).className).not.toContain('font-bold');
    });

    it('has one h1 for the open section on every width and signs out from the top bar', async () => {
        const { onLogout } = setup(FIVE, 'candidates');

        expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Quản lý ứng viên', 'Quản lý ứng viên']);
        await userEvent.click(screen.getAllByRole('button', { name: 'Đăng xuất' })[0]!);
        expect(onLogout).toHaveBeenCalled();
    });
});
