import { describe, expect, it } from 'vitest';
import cases from '../../backend/tests/contract/password-cases.json';
import { checkNewPassword } from './passwordRules';

describe('BUG-24: the web app applies the same length rules as the server', () => {
    it.each(cases.length)('%s → %s', (password, expected) => {
        const message = checkNewPassword(password ?? '');
        if (!password) expect(message).not.toBe('');
        else if (expected === 'ok') expect(message).toBe('');
        else expect(message).toContain(expected === 'short' ? 'tối thiểu' : 'quá dài');
    });
});
