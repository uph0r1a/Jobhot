import i18n from '../i18n';
/** Where the work is done (FEAT-08). The keys are `WorkModes.All` on the server. */
export const WORK_MODES = [
    {
        key: 'onsite',
        get label() {
            return i18n.t('Tại văn phòng');
        },
    },
    {
        key: 'remote',
        get label() {
            return i18n.t('Từ xa');
        },
    },
    {
        key: 'hybrid',
        get label() {
            return i18n.t('Kết hợp');
        },
    },
] as const;

export const workModeLabel = (key: string | null | undefined): string => WORK_MODES.find((mode) => mode.key === key)?.label ?? '';
