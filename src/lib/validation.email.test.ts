import { describe, expect, it } from 'vitest';
import cases from '../../backend/tests/contract/email-cases.json';
import { checkEmail, checkLoginEmail } from './validation';

// NEW-53: the server test `EmailValidationTests` reads the same file, so the two rules cannot drift apart.
describe('the shared e-mail rule', () => {
    it.each(cases.valid)('accepts %j', (address) => expect(checkEmail(address)).toBe(''));
    it.each(cases.invalid)('refuses %j', (address) => expect(checkEmail(address)).not.toBe(''));

    it('keeps sign-in open to an address made under the older rule', () => expect(checkLoginEmail('an.@example.com')).toBe(''));
});
