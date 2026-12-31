import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { expireSession, saveSession } from '../../lib/auth';
import SessionWatcher from './SessionWatcher';

describe('session expiry (FEAT-12)', () => {
    it('says the session ended and offers the way back', () => {
        saveSession({ role: 'employer', name: 'A' });
        expireSession();
        render(
            <MemoryRouter initialEntries={['/employer?tab=jobs']}>
                <SessionWatcher />
            </MemoryRouter>,
        );
        expect(screen.getByRole('alert')).toHaveTextContent('hết hạn');
        expect(screen.getByRole('link', { name: 'Đăng nhập lại' })).toBeInTheDocument();
        sessionStorage.clear();
    });
});
