import { afterEach, describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SiteHeader from './SiteHeader';
import SiteFooter from './SiteFooter';
import MobileNav from './MobileNav';
import { clearSession, saveSession } from '../../lib/auth';
import { canOpen, ROUTES, type RoutePath } from '../../routes/manifest';
import type { Role } from '../../types/api';
import { renderApp } from '../../test/render';

const hrefs = (root: HTMLElement) =>
    within(root)
        .queryAllByRole('link')
        .map((link) => link.getAttribute('href') as RoutePath);

const openMenus = async (role: Role | null) => {
    if (role) act(() => saveSession({ role, name: 'Người Thử' }));
    const view = renderApp(
        <>
            <SiteHeader />
            <SiteFooter />
            <MobileNav />
        </>,
    );
    if (role) await userEvent.click(screen.getByRole('button', { name: /Người Thử/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Mở menu' }));
    return view;
};

describe('app shell links (DES-05)', () => {
    afterEach(() => act(() => clearSession()));

    it.each([null, 'user', 'employer', 'admin'] as const)('offers %s only pages that exist and that they may open', async (role) => {
        const { container } = await openMenus(role);
        // The tab bar is drawn for visitors and job seekers only (PublicLayout), so it is judged for them only.
        const links = hrefs(container).filter((href) => href !== ('#main' as string));
        const shown =
            role === 'employer' || role === 'admin'
                ? links.filter(
                      (href) =>
                          !within(screen.getByRole('navigation', { name: 'Điều hướng nhanh' }))
                              .queryAllByRole('link')
                              .some((link) => link.getAttribute('href') === href),
                  )
                : links;
        for (const href of shown) {
            expect(Object.keys(ROUTES)).toContain(href);
            expect([href, canOpen(href, role)]).toEqual([href, true]);
        }
    });

    it.each([
        ['user', ['/overview', '/account', '/saved', '/applications', '/messages']],
        ['employer', ['/employer', '/messages']],
        ['admin', ['/admin']],
    ] as const)('puts the %s account pages in the phone menu too', async (role, expected) => {
        await openMenus(role);
        const menu = document.getElementById('mobile-menu') as HTMLElement;
        for (const path of expected) expect(hrefs(menu)).toContain(path);
        if (role === 'admin') expect(hrefs(menu)).not.toContain('/messages');
    });
});
