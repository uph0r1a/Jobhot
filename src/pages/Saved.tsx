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
import { fetchSavedJobs } from '../lib/jobs';

const Saved = () => {
    useDocumentTitle('Việc làm đã lưu');
    const { toggle } = useSavedJobs();
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setError('');
        setJobs(null);
        const result = await fetchSavedJobs();
        if (result.ok) setJobs(result.jobs);
        else { setJobs([]); setError(result.message || 'Không tải được việc làm đã lưu.'); }
    }, []);

    useEffect(() => { void load(); }, [load]);

    return (
        <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-6 md:px-12 md:pt-10">
            <h1 className="text-4xl md:text-5xl">Việc làm đã lưu</h1>
            {jobs && !error && <p className="tnum mt-2 text-muted">{jobs.length} việc làm</p>}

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
                                <JobCard headingLevel={2} job={job} saved onToggleSave={(item) => toggle(item.id, { onUnsaved: (id) => setJobs((current) => (current ?? []).filter((entry) => Number(entry.id) !== id)) })} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
};

export default Saved;
