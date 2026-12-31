import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import JobCard from './JobCard';
import { renderApp } from '../../test/render';
import type { Job } from '../../types/api';

const job: Job = { id: 1, title: 'Lập trình viên', company: 'ACME' } as Job;

describe('JobCard badge (NEW-126)', () => {
    it('marks a verified employer only', () => {
        const { unmount } = renderApp(<JobCard job={{ ...job, company_verified: true }} />);
        expect(screen.getByText('Đã xác minh')).toBeInTheDocument();
        unmount();

        renderApp(<JobCard job={job} />);
        expect(screen.queryByText('Đã xác minh')).not.toBeInTheDocument();
    });
});
