import { cleanQuery } from './format';

/** Field checks shared by the sign-in, register and reset pages. Each returns the Vietnamese message, or `''` when the value is fine. */
// NEW-53: the same pattern as `Input.IsValidEmail` on the server: dot-separated parts on both sides of one `@`, a dot after it, and no
// character that needs quoting. The 254 limit is the server's. `backend/tests/contract/email-cases.json` holds both sides to it.
const SHAPE = /^[^\p{C}\p{Z}@"(),:;<>[\]\\.]+(\.[^\p{C}\p{Z}@"(),:;<>[\]\\.]+)*@[^\p{C}\p{Z}@"(),:;<>[\]\\.]+(\.[^\p{C}\p{Z}@"(),:;<>[\]\\.]+)+$/u;

export const checkEmail = (value: string): string => {
    const email = cleanQuery(value);
    return !email ? 'Vui lòng nhập email.' : SHAPE.test(email) ? '' : 'Email không hợp lệ.';
};

/** Signing in stays loose: the server does not judge the shape there, and an account made under an older rule must still get in. */
export const checkLoginEmail = (value: string): string => (/.@./.test(value) ? '' : checkEmail(value));

/** Signing in only needs "something typed": the server decides whether it is right, and an old account may predate the length rule. */
export const checkLoginPassword = (value: string): string => (value ? '' : 'Vui lòng nhập mật khẩu.');

export const checkConfirm = (confirm: string, password: string): string => {
    if (!confirm) return 'Vui lòng xác nhận mật khẩu.';
    return confirm === password ? '' : 'Mật khẩu không khớp.';
};

export const checkFullName = (value: string): string => (cleanQuery(value) ? '' : 'Vui lòng nhập họ và tên.');
