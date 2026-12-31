import i18n from '../../i18n';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import CompanyAvatar from '../ui/CompanyAvatar';
import type { z } from '../../lib/zod';
import type * as schemas from '../../lib/apiSchemas';

export type CompanySummary = z.infer<typeof schemas.companySummary>;

/** Companies by their id (NEW-148): two with the same name are two rows with two pages. */
const CompanyRows = ({ companies }: { companies: readonly CompanySummary[] }) => (
    <ul>
        {companies.map((company) => (
            <li key={company.id} className="border-b border-line">
                <Link to={`/companies/${company.id}`} className="group flex items-center gap-4 py-4 focus-ring">
                    <CompanyAvatar name={company.name} logo={company.logo} />
                    <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-[22px] font-bold tracking-[-0.02em] group-hover:underline group-hover:decoration-ember group-hover:decoration-2 group-hover:underline-offset-4">
                            {company.name}
                        </p>
                        {company.locations.length > 0 && <p className="truncate text-sm text-muted">{company.locations.join(' · ')}</p>}
                    </div>
                    <span className="tnum flex shrink-0 items-center gap-1.5 text-sm text-muted">
                        {company.openJobs} {i18n.t('việc')} <ArrowRight className="size-4" aria-hidden="true" />
                    </span>
                </Link>
            </li>
        ))}
    </ul>
);

export default CompanyRows;
