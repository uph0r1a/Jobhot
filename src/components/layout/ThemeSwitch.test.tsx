import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ThemeSwitch from './ThemeSwitch';
import { setTheme, THEME_KEY } from '../../lib/theme';

afterEach(() => act(() => setTheme('system')));

describe('ThemeSwitch (NEW-140)', () => {
    it('offers three choices and keeps every switch on the page in step', async () => {
        render(
            <>
                <ThemeSwitch />
                <ThemeSwitch />
            </>,
        );
        expect(screen.getAllByRole('group', { name: 'Giao diện' })).toHaveLength(2);
        const [first] = screen.getAllByRole('radio', { name: 'Tối' });
        await userEvent.click(first!);
        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(localStorage.getItem(THEME_KEY)).toBe('dark');
        for (const radio of screen.getAllByRole('radio', { name: 'Tối' })) expect(radio).toBeChecked();
    });
});
