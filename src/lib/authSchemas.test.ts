import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { accountSchema, newPasswordSchema, otpSchema, roleSchema } from './authSchemas';

const messages = (schema: z.ZodMiniType, value: unknown) => Object.fromEntries((z.safeParse(schema, value).error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]));

/** The two password inputs of a form, by their HTML names. */
const typed = (first: string, again: string) => ({ 'new-password': first, 'confirm-password': again });

describe('auth form schemas (TS-13)', () => {
    it('judges the confirmation even while other fields are wrong', () => {
        const account = { name: ' ', username: 'x', ...typed('mat-khau-1', 'khac') };
        expect(Object.values(messages(accountSchema, account))).toEqual(['Vui lòng nhập họ và tên.', 'Email không hợp lệ.', 'Mật khẩu không khớp.']);
        expect(Object.values(messages(newPasswordSchema, typed('ngan', '')))).toEqual(['Mật khẩu tối thiểu 8 ký tự.', 'Vui lòng xác nhận mật khẩu.']);
    });

    it('asks for the account type before consent', () => {
        const empty = { role: null, industry: '', company: '', acceptTerms: false };
        expect(messages(roleSchema, empty)).toEqual({ role: 'Vui lòng chọn loại tài khoản.' });
        expect(messages(roleSchema, { ...empty, role: 'employer' })).toEqual({ company: 'Vui lòng nhập tên công ty.', acceptTerms: 'Vui lòng đồng ý để tạo tài khoản.' });
        expect(messages(roleSchema, { ...empty, role: 'employer', company: 'FPT', acceptTerms: true })).toEqual({});
    });

    it('wants a six-digit code', () => {
        expect(messages(otpSchema, { otp: '12345' })).toEqual({ otp: 'Vui lòng nhập đủ mã OTP (6 chữ số).' });
        expect(messages(otpSchema, { otp: '123456' })).toEqual({});
    });

    it('never compiles code, which the production CSP forbids', () => {
        expect(z.config().jitless).toBe(true);
    });
});
