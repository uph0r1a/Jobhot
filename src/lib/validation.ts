import { cleanQuery } from './format';

/** Field checks shared by the sign-in, register and reset pages. Each returns the Vietnamese message, or `''` when the value is fine. */
export const MIN_PASSWORD_LENGTH = 8;

export const checkEmail = (value: string): string => {
    const email = cleanQuery(value);
    if (!email) return 'Vui lòng nhập email.';
    return /^\S+@\S+\.\S+$/.test(email) ? '' : 'Email không hợp lệ.';
};

/** Signing in only needs "something typed": the server decides whether it is right, and an old account may predate the length rule. */
export const checkLoginPassword = (value: string): string => (value ? '' : 'Vui lòng nhập mật khẩu.');

export const checkNewPassword = (value: string): string => {
    if (!value) return 'Vui lòng nhập mật khẩu.';
    return value.length >= MIN_PASSWORD_LENGTH ? '' : `Mật khẩu tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.`;
};

export const checkConfirm = (confirm: string, password: string): string => {
    if (!confirm) return 'Vui lòng xác nhận mật khẩu.';
    return confirm === password ? '' : 'Mật khẩu không khớp.';
};

export const checkFullName = (value: string): string => (cleanQuery(value) ? '' : 'Vui lòng nhập họ và tên.');
