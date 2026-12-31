import { afterEach, describe, expect, it } from 'vitest';
import { errorMessage, setLanguage } from '.';
import en from './en';

afterEach(() => setLanguage('vi'));

describe('i18n (FEAT-24)', () => {
    it('keeps the server text in Vietnamese and translates by code in English', async () => {
        expect(errorMessage('application.duplicate', 'máy chủ')).toBe('máy chủ');
        await setLanguage('en');
        expect(errorMessage('application.duplicate', 'máy chủ')).toBe('You have already applied for this job.');
        expect(errorMessage('new.code', 'máy chủ')).toBe(en['error.unknown']);
    });
});
