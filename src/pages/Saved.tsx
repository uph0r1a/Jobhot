import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import JobCard from '../components/jobs/JobCard';
import Button from '../components/ui/Button';
import { JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import useSavedJobs from '../hooks/useSavedJobs';
import useDocumentTitle from '../hooks/useDocumentTitle';
import type { Job } from '../types/api';
import Pagination from '../components/dashboard/Pagination';
import { SAVED_PAGE_SIZE, fetchSavedJobs } from '../lib/jobs';

const Saved = () => {
    useDocumentTitle('Việc làm đã lưu');
    const { toggle } = useSavedJobs();
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);

    const load = useCallback(async () => {
        setError('');
        setJobs(null);
        const result = await fetchSavedJobs(page);
        if (result.ok) { setJobs(result.jobs); setTotal(result.total); }
        else { setJobs([]); setError(result.message || 'Không tải được việc làm đã lưu.'); }
    }, [page]);

    useEffect(() => { void load(); }, [load]);

    // After an unsave the page is one short: drop the card at once, then refill the page quietly (or step back when it was the last card of the last page).
    const removed = (id: number) => {
        setJobs((current) => (current ?? []).filter((entry) => Number(entry.id) !== id));
        setTotal((count) => Math.max(0, count - 1));
        void fetchSavedJobs(page).then((result) => {
            if (!result.ok) return;
            if (result.jobs.length === 0 && page > 1) setPage(page - 1);
            else { setJobs(result.jobs); setTotal(result.total); }
        });
    };

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="text-4xl md:text-5xl">Việc làm đã lưu</h1>
            {jobs && !error && <p className="tnum mt-2 text-muted">{total} việc làm</p>}

            <div className="mt-6 max-w-4xl">
                {jobs === null ? <JobListSkeleton count={3} /> : error ? (
                    <ErrorState message={error} onRetry={load} className="rounded-card border border-line bg-surface" />
                ) : jobs.length === 0 ? (
                    <EmptyState icon={Bookmark} title="Chưa lưu việc làm nào" action={<Button as={Link} to="/jobs">Tìm việc làm</Button>} className="rounded-card border border-line bg-surface">
                        Nhấn biểu tượng đánh dấu trên mỗi tin để lưu lại và xem sau.
                    </EmptyState>
                ) : (
                    <ul className="flex flex-col gap-3">
                        {jobs.map((job) => (
                            <li key={job.id}>
                                <JobCard headingLevel={2} job={job} saved onToggleSave={(item) => toggle(item.id, { onUnsaved: removed })} />
                            </li>
                        ))}
                    </ul>
                )}
                {jobs && !error && <Pagination page={page} pageSize={SAVED_PAGE_SIZE} total={total} onPage={setPage} />}
            </div>
        </div>
    );
};

export default Saved;
