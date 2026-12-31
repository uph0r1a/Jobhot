import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JobCard from './JobCard';
import useSavedJobs from '../../hooks/useSavedJobs';
import { clearSession } from '../../lib/auth';
import { toJob } from '../../lib/jobs';
import { jobPath } from '../../lib/jobUrl';
import { jobDto } from '../../test/dto';
import { renderApp } from '../../test/render';

// NEW-36: one access rule. A guest reads freely and is asked to sign in only to act, by the one prompt of the app.
const jobs = [1, 2, 3].map((id) => toJob(jobDto({ id, title: `Việc ${id}` })));

const List = () => {
    const saved = useSavedJobs();
    return jobs.map((job) => <JobCard key={job.id} job={job} onToggleSave={(picked) => void saved.toggle(picked.id)} />);
};

describe('guest access to job cards (NEW-36)', () => {
    const fetch = vi.fn();
    beforeEach(() => {
        clearSession();
        vi.stubGlobal('fetch', fetch);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('links every card to its public page and opens nothing by itself', () => {
        renderApp(<List />);
        for (const job of jobs) expect(screen.getByRole('link', { name: job.title })).toHaveAttribute('href', jobPath(job));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('asks a guest who saves to sign in, with one dialog for the whole list, and writes nothing', async () => {
        renderApp(<List />);
        await userEvent.click(screen.getAllByRole('button', { name: /lưu/i })[1]!);
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        expect(screen.getByRole('dialog')).toHaveTextContent('để lưu việc làm');
        expect(fetch).not.toHaveBeenCalled();
    });
});
