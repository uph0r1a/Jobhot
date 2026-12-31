import i18n from '../../i18n';
import { LEVELS as LEVEL_VALUES, type ApplicationStatus, type JobStatus, type Level } from '../../types/api';
import Chip, { type ChipTone } from '../ui/Chip';

export const LEVELS: readonly Level[] = LEVEL_VALUES;
export const LOCATIONS: readonly string[] = ['Hà Nội', 'Hồ Chí Minh', 'Đà Nẵng', 'Hải Phòng', 'Cần Thơ'];
export const EXPERIENCES: readonly string[] = ['Không yêu cầu', 'Dưới 1 năm', '1-2 năm', '2-3 năm', '2-4 năm', '3-5 năm', 'Trên 5 năm'];

/** Options of a select, plus the current value when it is not one of the standard ones (jobs written elsewhere). */
export const withCurrent = (options: readonly string[], current: string | null | undefined): readonly string[] => (current && !options.includes(current) ? [current, ...options] : options);

export const CANDIDATE_STATUS: Record<ApplicationStatus, { label: string; tone: ChipTone }> = {
    new: {
        get label() {
            return i18n.t('Mới');
        },
        tone: 'info',
    },
    reviewing: {
        get label() {
            return i18n.t('Đang xem xét');
        },
        tone: 'warn',
    },
    shortlisted: {
        get label() {
            return i18n.t('Tiềm năng');
        },
        tone: 'success',
    },
    interview: {
        get label() {
            return i18n.t('Phỏng vấn');
        },
        tone: 'info',
    },
    hired: {
        get label() {
            return i18n.t('Đã tuyển');
        },
        tone: 'success',
    },
    rejected: {
        get label() {
            return i18n.t('Từ chối');
        },
        tone: 'danger',
    },
    /** Set by the candidate only: shown and filterable, never offered as a status an employer can pick. */
    withdrawn: {
        get label() {
            return i18n.t('Đã rút đơn');
        },
        tone: 'neutral',
    },
};

export const CandidateStatusChip = ({ status }: { status: ApplicationStatus }) => {
    const config = CANDIDATE_STATUS[status] ?? CANDIDATE_STATUS.new;
    return <Chip tone={config.tone}>{config.label}</Chip>;
};

export const JOB_STATUS: Record<JobStatus, { label: string; tone: ChipTone }> = {
    pending: {
        get label() {
            return i18n.t('Chờ duyệt');
        },
        tone: 'warn',
    },
    active: {
        get label() {
            return i18n.t('Đang tuyển');
        },
        tone: 'success',
    },
    closed: {
        get label() {
            return i18n.t('Đã đóng');
        },
        tone: 'neutral',
    },
    rejected: {
        get label() {
            return i18n.t('Bị từ chối');
        },
        tone: 'danger',
    },
};

export const JobStatusChip = ({ status }: { status: JobStatus }) => {
    const config = JOB_STATUS[status] ?? JOB_STATUS.closed;
    return <Chip tone={config.tone}>{config.label}</Chip>;
};

export const PAGE_SIZE = 10;
