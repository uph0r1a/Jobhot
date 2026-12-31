import { checkConfirm, checkEmail, checkFullName } from './validation';
import { checkNewPassword } from './passwordRules';
import { judged, z } from './zod';

/** The forms of the register and password-reset pages (TS-13). The messages come from `validation.ts`, which the sign-in page also uses, so each rule is written once. */

// A field's key is also the input's HTML `name` (react-hook-form finds the field by it), and password managers read that name.
export const accountSchema = judged(
    { name: z.string(), username: z.string(), 'new-password': z.string(), 'confirm-password': z.string() },
    {
        name: (values) => checkFullName(values.name),
        username: (values) => checkEmail(values.username),
        'new-password': (values) => checkNewPassword(values['new-password']),
        'confirm-password': (values) => checkConfirm(values['confirm-password'], values['new-password']),
    },
);

export const roleSchema = judged(
    {
        // An untouched radio group reads as null.
        role: z.nullable(z.enum(['job_seeker', 'employer'])),
        industry: z.string(),
        company: z.string(),
        acceptTerms: z.boolean(),
    },
    {
        role: (values) => (values.role ? '' : 'Vui lòng chọn loại tài khoản.'),
        // NEW-53: the server refuses an employer without one
        company: (values) => (values.role !== 'employer' || /[\p{L}\p{N}]/u.test(values.company) ? '' : 'Vui lòng nhập tên công ty.'),
        // One thing at a time: consent is asked for once an account type is chosen (SEC-20: never pre-ticked).
        acceptTerms: (values) => (!values.role || values.acceptTerms ? '' : 'Vui lòng đồng ý để tạo tài khoản.'),
    },
);

export const emailSchema = judged({ username: z.string() }, { username: (values) => checkEmail(values.username) });

export const otpSchema = judged({ otp: z.string() }, { otp: (values) => (values.otp.length === 6 ? '' : 'Vui lòng nhập đủ mã OTP (6 chữ số).') });

export const newPasswordSchema = judged(
    { 'new-password': z.string(), 'confirm-password': z.string() },
    {
        'new-password': (values) => checkNewPassword(values['new-password']),
        'confirm-password': (values) => checkConfirm(values['confirm-password'], values['new-password']),
    },
);
