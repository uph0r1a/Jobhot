import i18n from '../../i18n';
import { Link } from 'react-router-dom';
import CompanyAvatar from '../ui/CompanyAvatar';
import type { Job } from '../../types/api';

export interface Employer {
    name: string;
    logo: string | null | undefined;
    openJobs: number;
}

/** Distinct companies behind the given jobs, the one with most jobs first. There is no companies endpoint (see the Companies page), so this is what the latest jobs show. */
export const employersFrom = (jobs: Job[], limit = 6): Employer[] => {
    const map = new Map<string, Employer>();
    for (const job of jobs) {
        const entry = map.get(job.company) ?? { name: job.company, logo: job.logo, openJobs: 0 };
        entry.openJobs += 1;
        entry.logo ??= job.logo;
        map.set(job.company, entry);
    }
    return [...map.values()].sort((a, b) => b.openJobs - a.openJobs || a.name.localeCompare(b.name, 'vi')).slice(0, limit);
};

const FeaturedEmployers = ({ employers }: { employers: Employer[] }) =>
    employers.length === 0 ? null : (
        <section aria-labelledby="featured-employers" className="mx-auto max-w-wide px-5 pb-16 md:px-12 md:pb-[72px]">
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <h2 id="featured-employers" className="text-[32px] md:text-4xl">
                    {i18n.t('Đang tuyển gần đây')}
                </h2>
                <Link to="/companies" className="inline-flex min-h-11 items-center rounded-md text-sm font-bold text-ember-deep underline-offset-4 focus-ring hover:underline">
                    {i18n.t('Xem tất cả công ty')}
                </Link>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {employers.map((employer) => (
                    <li key={employer.name}>
                        <Link
                            to={`/jobs?keyword=${encodeURIComponent(employer.name)}`}
                            className="flex min-h-11 items-center gap-4 rounded-card border border-line bg-surface p-4 focus-ring hover:border-line-strong"
                        >
                            <CompanyAvatar name={employer.name} logo={employer.logo} />
                            <span className="min-w-0">
                                <span className="block truncate font-bold">{employer.name}</span>
                                <span className="tnum block text-sm text-muted">
                                    {employer.openJobs} {i18n.t('việc mới đăng')}
                                </span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );

export default FeaturedEmployers;
