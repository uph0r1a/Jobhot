import i18n from '../../i18n';
import { CheckCircle2, Clock3, Eye, HelpCircle, XCircle, type LucideIcon } from 'lucide-react';
import type { ChipTone } from '../ui/Chip';

interface Status {
    label: string;
    tone: ChipTone;
    icon: LucideIcon;
}

// Each status has a label AND an icon — colour is never the only signal.
const STATUS: Record<string, { label: string; tone: ChipTone; icon: LucideIcon }> = {
    new: {
        get label() {
            return i18n.t('Đang chờ');
        },
        tone: 'warn',
        icon: Clock3,
    },
    reviewing: {
        get label() {
            return i18n.t('Đang xét');
        },
        tone: 'info',
        icon: Eye,
    },
    shortlisted: {
        get label() {
            return i18n.t('Phù hợp');
        },
        tone: 'success',
        icon: CheckCircle2,
    },
    interview: {
        get label() {
            return i18n.t('Phỏng vấn');
        },
        tone: 'info',
        icon: Eye,
    },
    hired: {
        get label() {
            return i18n.t('Đã tuyển');
        },
        tone: 'success',
        icon: CheckCircle2,
    },
    rejected: {
        get label() {
            return i18n.t('Từ chối');
        },
        tone: 'danger',
        icon: XCircle,
    },
    withdrawn: {
        get label() {
            return i18n.t('Đã rút đơn');
        },
        tone: 'neutral',
        icon: HelpCircle,
    },
};
const UNKNOWN: { label: string; tone: ChipTone; icon: LucideIcon } = {
    get label() {
        return i18n.t('Không rõ');
    },
    tone: 'neutral',
    icon: HelpCircle,
};

export const statusOf = (status: string): Status => STATUS[status] ?? UNKNOWN;
