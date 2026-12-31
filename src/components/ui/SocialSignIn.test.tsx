import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import SocialSignIn from './SocialSignIn';

describe('SocialSignIn (UI-10)', () => {
    it('renders nothing while no provider is enabled, so there is never a dead button', () => {
        const { container } = render(<SocialSignIn providers={[]} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('renders one link per enabled provider that goes to the API and a divider to the e-mail form', () => {
        render(<SocialSignIn providers={['google', 'zalo']} />);
        expect(screen.getByRole('link', { name: 'Tiếp tục với Google' })).toHaveAttribute('href', '/api/v1/auth/external/google');
        expect(screen.getByRole('link', { name: 'Tiếp tục với Zalo' })).toHaveAttribute('href', '/api/v1/auth/external/zalo');
        expect(screen.queryByRole('link', { name: /Facebook/ })).not.toBeInTheDocument();
        expect(screen.getByRole('separator', { name: 'hoặc dùng email' })).toBeInTheDocument();
    });

    it('takes the verb from the page: register says "Đăng ký với"', () => {
        render(<SocialSignIn providers={['google']} verb="Đăng ký với" />);
        expect(screen.getByRole('link', { name: 'Đăng ký với Google' })).toBeInTheDocument();
    });

    it('notes the page to come back to when a provider is chosen (NEW-168)', () => {
        render(<SocialSignIn providers={['google']} from="/jobs/7?a=1" />);
        const link = screen.getByRole('link', { name: 'Tiếp tục với Google' });
        link.addEventListener('click', (event) => event.preventDefault());
        link.click();
        expect(sessionStorage.getItem('jobhot.returnTo')).toBe('/jobs/7?a=1');
        sessionStorage.clear();
    });
});
