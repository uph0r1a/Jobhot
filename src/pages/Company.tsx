import i18n from '../i18n';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import Skeleton from '../components/ui/Skeleton';
import { ErrorState } from '../components/ui/States';
import CompanyJobs from '../components/companies/CompanyJobs';
import FollowButton from '../components/companies/FollowButton';
import useDocumentMeta from '../hooks/useDocumentMeta';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { useSession } from '../lib/auth';
import * as schemas from '../lib/apiSchemas';

/** NEW-148: one company by its id. */
const Company = () => {
    const { id = '' } = useParams();
    // only digits reach the API path
    const companyId = /^\d{1,9}$/.test(id) ? Number(id) : 0;
    const { isLoggedIn, role } = useSession();
    const seeker = isLoggedIn && role === 'user';
    const company = useRest(`/companies/${companyId}`, schemas.publicCompany);
    const followed = useRest(seeker ? '/me/followed-companies' : null, schemas.companySummaries);
    const [page, setPage] = useState(1);
    useDocumentTitle(company.data?.name ?? i18n.t('Công ty'));
    const name = company.data?.name;
    useDocumentMeta(name ? { title: name, description: i18n.t('Việc làm đang tuyển tại {{v0}}.', { v0: name }), path: window.location.pathname } : {});

    const facts = company.data
        ? [
              [i18n.t('Lĩnh vực'), company.data.industry],
              [i18n.t('Quy mô'), company.data.size],
              [i18n.t('Địa chỉ'), company.data.address],
              ['Website', company.data.website],
          ].filter((fact): fact is [string, string] => Boolean(fact[1]))
        : [];

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <Link to="/companies" className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-semibold text-ember-deep focus-ring hover:underline">
                <ArrowLeft className="size-4" aria-hidden="true" />
                {i18n.t('Tất cả công ty')}
            </Link>

            {company.error ? (
                <ErrorState message={company.error} onRetry={company.reload} />
            ) : !company.data ? (
                <Skeleton className="mt-4 h-32" />
            ) : (
                <>
                    <div className="mt-4 flex flex-wrap items-center gap-4">
                        <CompanyAvatar name={company.data.name} logo={company.data.logo} size="lg" />
                        <h1 className="min-w-0 flex-1 break-words text-3xl md:text-4xl">{company.data.name}</h1>
                        {/* employers and administrators cannot follow; a visitor is asked to sign in */}
                        {(!isLoggedIn || (seeker && followed.data)) && (
                            <FollowButton companyId={companyId} name={company.data.name} following={followed.data?.some((c) => c.id === companyId) ?? false} onChanged={followed.reload} />
                        )}
                    </div>

                    {facts.length > 0 && (
                        <dl className="mt-6 grid gap-3 sm:grid-cols-2">
                            {facts.map(([label, value]) => (
                                <div key={label}>
                                    <dt className="text-sm text-muted">{label}</dt>
                                    <dd className="break-words font-semibold">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                    {company.data.description && <p className="reading mt-6 whitespace-pre-line text-muted">{company.data.description}</p>}

                    <h2 className="mb-4 mt-10 text-2xl">{i18n.t('Việc đang tuyển')}</h2>
                    <CompanyJobs path={`/companies/${companyId}/jobs`} page={page} onPage={setPage} empty={i18n.t('Công ty hiện chưa có tin đang tuyển.')} />
                </>
            )}
        </div>
    );
};

export default Company;
