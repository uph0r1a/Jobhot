import { describe, expect, it } from 'vitest';
import { checkConfirm, checkEmail, checkFullName, checkLoginPassword } from './validation';
import { checkNewPassword } from './passwordRules';
import { parseSocialProviders } from './config';

describe('field checks (UI-10)', () => {
    it('checkEmail', () => {
        expect(checkEmail('')).toBe('Vui lòng nhập email.');
        expect(checkEmail('   ')).toBe('Vui lòng nhập email.');
        expect(checkEmail('an@')).toBe('Email không hợp lệ.');
        expect(checkEmail('a n@example.com')).toBe('Email không hợp lệ.');
        expect(checkEmail('  an@example.com ')).toBe('');
    });

    it('passwords: sign-in only needs something typed, a new one needs 8 characters, the confirmation must match', () => {
        expect(checkLoginPassword('')).toBe('Vui lòng nhập mật khẩu.');
        expect(checkLoginPassword('abc')).toBe('');
        expect(checkNewPassword('')).toBe('Vui lòng nhập mật khẩu.');
        expect(checkNewPassword('1234567')).toBe('Mật khẩu tối thiểu 8 ký tự.');
        expect(checkNewPassword('12345678')).toBe('');
        expect(checkConfirm('', 'x')).toBe('Vui lòng xác nhận mật khẩu.');
        expect(checkConfirm('a', 'b')).toBe('Mật khẩu không khớp.');
        expect(checkConfirm('a', 'a')).toBe('');
    });

    it('checkFullName treats Vietnamese text in either Unicode form as a name and blanks as none', () => {
        expect(checkFullName('  ')).toBe('Vui lòng nhập họ và tên.');
        expect(checkFullName('Nguyễn Văn A')).toBe('');
        expect(checkFullName('Nguye\u0302\u0303n')).toBe('');
    });
});

describe('parseSocialProviders (UI-10)', () => {
    it('offers nothing unless the operator lists a provider', () => {
        expect(parseSocialProviders(undefined)).toEqual([]);
        expect(parseSocialProviders('')).toEqual([]);
    });

    it('keeps known names in a fixed order, ignores case, spaces, repeats and unknown names', () => {
        expect(parseSocialProviders(' Zalo, google ,google,myspace')).toEqual(['google', 'zalo']);
    });
});
