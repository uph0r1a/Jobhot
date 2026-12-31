import { describe, expect, it } from 'vitest';
import { roleSchema } from '../lib/authSchemas';

describe('the role step (NEW-53)', () => {
    const choose = (role: 'job_seeker' | 'employer', company: string) => roleSchema.safeParse({ role, industry: '', company, acceptTerms: true }).success;

    it('needs a company name from an employer only', () => {
        expect(choose('employer', '  ')).toBe(false);
        expect(choose('employer', '...')).toBe(false);
        expect(choose('employer', 'FPT Software')).toBe(true);
        expect(choose('job_seeker', '')).toBe(true);
    });
});
