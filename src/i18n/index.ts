/// <reference types="vite/client" />
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

type Language = 'vi' | 'en';

const STORAGE = 'jobhot.language';
/** English stays off until every page is translated (FEAT-24). */
export const englishEnabled = import.meta.env.VITE_ENABLE_ENGLISH === '1';

// Keys are the Vietnamese text itself, so Vietnamese needs no dictionary. Errors are keyed `error.<code>`.
void i18n.use(initReactI18next).init({
    lng: 'vi',
    fallbackLng: false,
    resources: {},
    keySeparator: false,
    nsSeparator: false,
    initAsync: false,
    interpolation: { escapeValue: false },
    react: { bindI18nStore: 'added' },
});

/** English is downloaded only when chosen. */
export const setLanguage = async (next: Language): Promise<void> => {
    try {
        localStorage.setItem(STORAGE, next);
    } catch {
        // Private mode: the choice lasts until reload.
    }
    if (next === 'en') i18n.addResourceBundle('en', 'translation', (await import('./en')).default);
    await i18n.changeLanguage(next);
    document.documentElement.lang = next;
};

const stored = (): string | null => {
    try {
        return localStorage.getItem(STORAGE);
    } catch {
        return null;
    }
};

if (englishEnabled && stored() === 'en') void setLanguage('en').catch(() => undefined);

/** The server words errors in Vietnamese; other languages go by its stable code. */
export const errorMessage = (code: string | undefined, serverText: string): string => {
    if (i18n.language === 'vi') return serverText;
    const key = `error.${code ?? ''}`;
    return i18n.exists(key) ? i18n.t(key) : i18n.t('error.unknown');
};

export default i18n;
