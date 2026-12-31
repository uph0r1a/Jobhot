import JobCard from '../jobs/JobCard';
import Pagination from '../ui/Pagination';
import Skeleton from '../ui/Skeleton';
import { ErrorState } from '../ui/States';
import { useRest } from '../../hooks/useRest';
import useSavedJobs from '../../hooks/useSavedJobs';
import { toJob } from '../../lib/jobs';
import * as schemas from '../../lib/apiSchemas';

const PAGE_SIZE = 10;

/** A paged list of open jobs from `path`: one company's, or those of every followed company. */
const CompanyJobs = ({ path, page, onPage, empty }: { path: string; page: number; onPage: (page: number) => void; empty: string }) => {
    const list = useRest(path, schemas.paged(schemas.job), { page, pageSize: PAGE_SIZE });
    const saved = useSavedJobs();

    if (list.error && !list.data) return <ErrorState message={list.error} onRetry={list.reload} />;
    if (!list.data) return <Skeleton className="h-40" />;
    if (list.data.total === 0) return <p className="text-sm text-muted">{empty}</p>;

    return (
        <>
            <ul className="space-y-3">
                {list.data.items.map(toJob).map((job) => (
                    <li key={job.id}>
                        <JobCard job={job} saved={saved.isSaved(job.id)} onToggleSave={(picked) => void saved.toggle(picked.id)} />
                    </li>
                ))}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={onPage} />
        </>
    );
};

export default CompanyJobs;
