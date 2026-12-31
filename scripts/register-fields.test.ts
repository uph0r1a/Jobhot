// BUG-40: the server accepts exactly the industries the sign-up form offers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const names = (file: string, pattern: RegExp, quoted: RegExp) => [...(readFileSync(file, 'utf8').match(pattern)?.[1] ?? '').matchAll(quoted)].map((match) => match[1]);

describe('sign-up industries (BUG-40)', () => {
    it('are the same in the form and the API', () => {
        const form = names('src/hooks/useIndustries.ts', /const INDUSTRIES = \[([\s\S]*?)\]/, /'([^']+)'/g);
        const api = names('backend/src/JobHot.Application/Auth/AuthService.cs', /HashSet<string> Industries[^{]*\{([\s\S]*?)\};/, /"([^"]+)"/g);
        expect(form.length).toBeGreaterThan(5);
        expect(api).toEqual(form);
    });
});
