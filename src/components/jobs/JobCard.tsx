import i18n from '../../i18n';
import VerifiedBadge from './VerifiedBadge';
import { jobPath } from '../../lib/jobUrl';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import CompanyAvatar from '../ui/CompanyAvatar';
import Chip from '../ui/Chip';
import { deadlineLabel, isPastDeadline, isNewJob, cx } from '../../lib/format';
import type { Job } from '../../types/api';

/**
 * Job card per docs/design (ember-*-jobs / home). The title is the one real link; its ::after stretches
 * over the card so the whole card is clickable (NEW-76) while the save button stays a separate control.
 */
interface JobCardProps {
    job: Job;
    saved?: boolean;
    onToggleSave?: (job: Job) => void;
    className?: string;
    /** `h3` under a section heading (the landing page), `h2` when the list follows the page's `h1` directly: levels must not skip (UI-16). */
    headingLevel?: 2 | 3;
    /** The card sits on the ember panel of the home page, whose ring colour differs from the card's: the save button takes the theme's ring back from `--card-focus`. */
    onEmber?: boolean;
    /** The card whose job is open in the pane beside the list. */
    current?: boolean;
}

const JobCard = ({ job, saved = false, onToggleSave, className, headingLevel = 3, onEmber = false, current = false }: JobCardProps) => {
    const Heading = headingLevel === 2 ? 'h2' : 'h3';
    const expired = isPastDeadline(job);
    const label = deadlineLabel(job);

    return (
        <article className={cx('relative flex gap-3.5 rounded-card border border-line bg-surface p-4 text-ink transition-colors hover:border-line-strong', current && 'border-ink hover:border-ink', className)}>
            <CompanyAvatar name={job.company} logo={job.logo} />

            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Heading className="font-sans text-base leading-snug tracking-normal">
                        <Link
                            to={jobPath(job)}
                            aria-current={current ? 'true' : undefined}
                            className={cx(
                                'rounded-sm after:absolute after:inset-0 after:rounded-card focus-ring after:focus-visible:outline-2 after:focus-visible:outline-offset-2',
                                onEmber ? '[--color-focus:var(--card-focus)] after:focus-visible:outline-on-ember' : 'after:focus-visible:outline-focus',
                            )}
                        >
                            {job.title}
                        </Link>
                    </Heading>
                    {job.featured && <Chip tone="ember">{i18n.t('Nổi bật · Tài trợ')}</Chip>}
                    {isNewJob(job.created_at) && <Chip tone="ember">{i18n.t('Mới')}</Chip>}
                </div>

                <p className="mb-2.5 mt-0.5 text-sm text-muted">
                    {job.company}
                    {job.location && <> · {job.location}</>}
                    {job.company_verified && (
                        <span className="ml-2 inline-block align-middle">
                            <VerifiedBadge />
                        </span>
                    )}
                </p>

                {job.salary && <p className="tnum mb-2 text-base font-bold">{job.salary}</p>}

                <div className="flex flex-wrap gap-2">
                    {job.work_type && <Chip>{job.work_type}</Chip>}
                    {label && <Chip tone={expired ? 'neutral' : 'warn'}>{label}</Chip>}
                </div>
            </div>

            <button
                type="button"
                onClick={() => onToggleSave?.(job)}
                aria-pressed={saved}
                aria-label={saved ? i18n.t('Bỏ lưu: {{v0}}', { v0: job.title }) : i18n.t('Lưu việc làm: {{v0}}', { v0: job.title })}
                className={cx('relative z-10 flex size-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-ink focus-ring hover:bg-sunken', onEmber && '[--color-focus:var(--card-focus)]')}
            >
                <Bookmark className={cx('size-5', saved && 'fill-ink')} aria-hidden="true" />
            </button>
        </article>
    );
};

export default JobCard;
