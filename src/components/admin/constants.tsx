import i18n from '../../i18n';
import type { JobStatus } from '../../types/api';
import Chip, { type ChipTone } from '../ui/Chip';

export const ADMIN_PAGE_SIZE = 15;

export const JOB_STATUS: Record<JobStatus, { label: string; tone: ChipTone }> = {
    active: {
        get label() {
            return i18n.t('Đang tuyển');
        },
        tone: 'success',
    },
    pending: {
        get label() {
            return i18n.t('Chờ duyệt');
        },
        tone: 'warn',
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

export const ROLE: Record<'user' | 'employer', { label: string; tone: ChipTone }> = {
    employer: {
        get label() {
            return i18n.t('Nhà tuyển dụng');
        },
        tone: 'info',
    },
    user: {
        get label() {
            return i18n.t('Người tìm việc');
        },
        tone: 'sunken',
    },
};

export const JobStatusChip = ({ status }: { status: JobStatus }) => {
    const config = JOB_STATUS[status] ?? JOB_STATUS.closed;
    return <Chip tone={config.tone}>{config.label}</Chip>;
};
