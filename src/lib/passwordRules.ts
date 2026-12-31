// BUG-24: apart from validation.ts so it stays out of the first download; only the password forms need it.
export const MIN_PASSWORD_LENGTH = 8;
/** bcrypt reads no further. The server holds the same two numbers (`PasswordRules.cs`) and also refuses breached passwords. */
export const MAX_PASSWORD_BYTES = 72;

export const checkNewPassword = (value: string): string => {
    if (!value) return 'Vui lòng nhập mật khẩu.';
    // BUG-24: characters are counted as the server counts them (code points), the upper limit in UTF-8 bytes
    if ([...value].length < MIN_PASSWORD_LENGTH) return `Mật khẩu tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.`;
    return new TextEncoder().encode(value).length > MAX_PASSWORD_BYTES ? 'Mật khẩu quá dài.' : '';
};
