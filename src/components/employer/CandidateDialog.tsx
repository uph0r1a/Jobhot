import i18n from '../../i18n';
import { useState } from 'react';
import { MapPin, Clock3, Mail, Phone, Download } from 'lucide-react';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import Dialog from '../ui/Dialog';
import { Notice } from '../ui/States';
import { restDownload, saveBlob } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { Applicant } from '../../types/rest';
import { CandidateStatusChip } from './constants';
import CvPreview from './CvPreview';
import InterviewPanel from '../applications/InterviewPanel';
import CandidateActions from './CandidateActions';

/** "React, Node.js ,  SQL" → ["React", "Node.js", "SQL"]. Skills are free text on the profile. */
export const splitSkills = (skills: string | null | undefined): string[] =>
    skills
        ? skills
              .split(/[,;\n]/)
              .map((skill) => skill.trim())
              .filter(Boolean)
        : [];

const CandidateDialog = ({ candidate, onClose, onSaved }: { candidate: Applicant; onClose: () => void; onSaved?: () => void }) => {
    const [downloading, setDownloading] = useState(false);
    const [error, setError] = useState('');
    const skills = splitSkills(candidate.skills);

    const downloadCv = async () => {
        setError('');
        setDownloading(true);
        const result = await restDownload(`/employer/applications/${candidate.applicationId}/cv`);
        setDownloading(false);

        if (!result.ok || !result.blob) return setError(result.message || i18n.t('Không tải được CV.'));
        saveBlob(result.blob, result.fileName || candidate.cvName || `cv-${candidate.applicationId}.pdf`);
    };

    return (
        <Dialog size="lg" title={i18n.t('Hồ sơ ứng viên')} onClose={onClose}>
            <div className="flex items-start gap-4">
                <Avatar name={candidate.fullName} size="lg" />
                <div>
                    <h3 className="text-xl">{candidate.fullName}</h3>
                    {candidate.position && <p className="text-[15px] text-muted">{candidate.position}</p>}
                    <p className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-muted">
                        {candidate.address && (
                            <span className="inline-flex items-center gap-1">
                                <MapPin className="size-3.5" aria-hidden="true" />
                                {candidate.address}
                            </span>
                        )}
                        {candidate.experience && (
                            <span className="inline-flex items-center gap-1">
                                <Clock3 className="size-3.5" aria-hidden="true" />
                                {candidate.experience}
                            </span>
                        )}
                    </p>
                </div>
            </div>

            <dl className="mt-6 space-y-5 text-[15px]">
                <div>
                    <dt className="mb-1 text-xs font-bold text-muted">{i18n.t('Ứng tuyển')}</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                        <span>{candidate.jobTitle}</span>
                        <span className="text-[13px] text-muted">· {formatDate(candidate.appliedAt)}</span>
                        <CandidateStatusChip status={candidate.status} />
                    </dd>
                </div>
                <div>
                    <dt className="mb-1 text-xs font-bold text-muted">{i18n.t('Liên hệ')}</dt>
                    <dd className="flex flex-wrap gap-x-5 gap-y-1">
                        <a className="inline-flex min-h-11 items-center gap-1.5 underline-offset-4 hover:underline" href={`mailto:${candidate.email}`}>
                            <Mail className="size-4" aria-hidden="true" />
                            {candidate.email}
                        </a>
                        {candidate.phone && (
                            <a className="inline-flex min-h-11 items-center gap-1.5 underline-offset-4 hover:underline" href={`tel:${candidate.phone}`}>
                                <Phone className="size-4" aria-hidden="true" />
                                {candidate.phone}
                            </a>
                        )}
                    </dd>
                </div>
                {skills.length > 0 && (
                    <div>
                        <dt className="mb-2 text-xs font-bold text-muted">{i18n.t('Kỹ năng')}</dt>
                        <dd className="flex flex-wrap gap-2">
                            {skills.map((skill) => (
                                <Chip key={skill} tone="sunken">
                                    {skill}
                                </Chip>
                            ))}
                        </dd>
                    </div>
                )}
            </dl>
            {candidate.coverLetter && (
                <section>
                    <h4 className="mb-1 text-xs font-bold text-muted">{i18n.t('Thư giới thiệu')}</h4>
                    <p className="reading whitespace-pre-line text-sm">{candidate.coverLetter}</p>
                </section>
            )}

            {candidate.status === 'interview' && <InterviewPanel applicationId={candidate.applicationId} party="employer" />}

            {error && <Notice className="mt-6">{error}</Notice>}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-control bg-sunken px-4 py-3">
                <p className="text-[13px] text-muted">
                    {candidate.status === 'withdrawn'
                        ? i18n.t('Ứng viên đã rút đơn, CV đã được ẩn.')
                        : candidate.hasCv
                          ? i18n.t('CV đính kèm: {{value}}', { value: candidate.cvName || i18n.t('có') })
                          : i18n.t('Ứng viên chưa tải CV lên.')}
                </p>
                {candidate.hasCv && (
                    <Button variant="secondary" size="sm" className="h-11" loading={downloading} onClick={() => void downloadCv()}>
                        <Download className="size-4" aria-hidden="true" />
                        {i18n.t('Tải CV')}
                    </Button>
                )}
            </div>
            {candidate.hasCv && <CvPreview key={candidate.applicationId} applicationId={candidate.applicationId} />}
            <CandidateActions candidate={candidate} onSaved={onSaved} />
        </Dialog>
    );
};

export default CandidateDialog;
