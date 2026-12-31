import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fromUrl, pageFromUrl } from '../../hooks/useUrlFilters';
import { ToastProvider } from '../ui/Toast';
import UsersTab from './UsersTab';

describe('admin lists and the address (FEAT-29)', () => {
    it('ignores values the list does not accept', () => {
        window.history.replaceState(null, '', '/dashboard?sort=drop&page=-4');
        expect(fromUrl('sort', '-created', ['name'])).toBe('-created');
        expect(pageFromUrl()).toBe(1);
    });

    it('starts from the address and writes changes back, keeping the tab', () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => new Promise(() => {})),
        );
        window.history.replaceState(null, '', '/dashboard?tab=users&q=an&role=employer');
        render(
            <ToastProvider>
                <UsersTab onChanged={() => {}} />
            </ToastProvider>,
        );
        expect(screen.getByRole('searchbox')).toHaveValue('an');
        expect(screen.getByLabelText('Lọc theo vai trò')).toHaveValue('employer');
        fireEvent.change(screen.getByLabelText('Lọc theo trạng thái'), { target: { value: 'suspended' } });
        expect(window.location.search).toBe('?tab=users&q=an&role=employer&status=suspended');
        vi.unstubAllGlobals();
    });
});
