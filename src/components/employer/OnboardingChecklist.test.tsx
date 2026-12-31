import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import OnboardingChecklist from './OnboardingChecklist';
import { isCompanyComplete } from '../../lib/companyProfile';

const show = (profileDone: boolean, jobDone: boolean, reviewDone: boolean) => {
    const onCompany = vi.fn();
    const view = render(<OnboardingChecklist profileDone={profileDone} jobDone={jobDone} reviewDone={reviewDone} onCompany={onCompany} onJobs={vi.fn()} onCandidates={vi.fn()} />);
    return { ...view, onCompany };
};

describe('OnboardingChecklist (FEAT-28)', () => {
    it('starts with the profile and offers no later step yet', async () => {
        const { onCompany } = show(false, false, false);
        expect(screen.getByText('Đã xong 0/3 bước')).toBeInTheDocument();
        expect(screen.getAllByRole('button')).toHaveLength(1);
        await userEvent.click(screen.getByRole('button', { name: 'Cập nhật hồ sơ' }));
        expect(onCompany).toHaveBeenCalled();
    });

    it('moves on to the next open step', () => {
        show(true, false, false);
        expect(screen.getByRole('button', { name: 'Đến tin đăng' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Đến ứng viên' })).toBeNull();
    });

    it('is gone once everything is done', () => {
        const { container } = show(true, true, true);
        expect(container).toBeEmptyDOMElement();
    });

    it('needs a name, an address and a description', () => {
        expect(isCompanyComplete({ company: 'ACME', address: 'Huế', bio: 'x' })).toBe(true);
        expect(isCompanyComplete({ company: 'ACME', address: ' ', bio: 'x' })).toBe(false);
        expect(isCompanyComplete({ company: 'ACME', address: 'Huế' })).toBe(false);
    });
});
