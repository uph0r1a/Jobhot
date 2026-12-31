import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import JobCard from './JobCard';
import { toJob } from '../../lib/jobs';
import { jobDto } from '../../test/dto';
import { renderApp } from '../../test/render';

// NEW-107: the server's "is it open" answer wins over a device clock that says there is still time.
describe('JobCard open state (NEW-107)', () => {
    const card = (fields: Parameters<typeof jobDto>[0]) => renderApp(<JobCard job={toJob(jobDto(fields))} />);

    it('shows an active posting the server calls closed as expired', () => {
        card({ deadline: '2099-01-01', isOpen: false });
        expect(screen.getByText('Hết hạn')).toBeInTheDocument();
        expect(screen.queryByText(/^Còn /)).not.toBeInTheDocument();
    });

    it('counts down an open posting', () => {
        card({ deadline: '2099-01-01', isOpen: true });
        expect(screen.getByText(/^Còn /)).toBeInTheDocument();
    });
});
