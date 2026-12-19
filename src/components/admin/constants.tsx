import type { JobStatus } from '../../types/api';
import Chip, { type ChipTone } from '../ui/Chip';

export const ADMIN_PAGE_SIZE = 15;

export const JOB_STATUS: Record<JobStatus, { label: string; tone: ChipTone }> = {
    active: { label: 'Đang tuyển', tone: 'success' },
    pending: { label: 'Chờ duyệt', tone: 'warn' },
    closed: { label: 'Đã đóng', tone: 'neutral' },
};

export const ROLE: Record<'user' | 'employer', { label: string; tone: ChipTone }> = {
    employer: { label: 'Nhà tuyển dụng', tone: 'info' },
    user: { label: 'Người tìm việc', tone: 'sunken' },
};

export const JobStatusChip = ({ status }: { status: JobStatus }) => {
    const config = JOB_STATUS[status] ?? JOB_STATUS.closed;
    return <Chip tone={config.tone}>{config.label}</Chip>;
};

// Stored category icons are emoji glyphs in the database (a migration to icon keys is a backend item).
export const CATEGORY_ICONS = ['💻', '📣', '🎨', '💰', '🏥', '📚', '🏗️', '🚚', '👥', '💼', '📞', '🏛️', '🔬', '⚖️', '✈️', '🍽️', '📦', '🌿', '📐', '🎮', '📂', '🖥️', '📊', '🧬', '🏦'];

export const DEFAULT_ICON = '📂';
