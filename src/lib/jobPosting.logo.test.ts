import { expect, it } from 'vitest';
import { buildJobPostingLd } from './jobPosting';
import type { Job } from '../types/api';

it('gives an uploaded logo its full address in the structured data (FEAT-09)', () => {
    const ld = buildJobPostingLd({ id: 1, title: 'Dev', company: 'ACME', logo: '/api/v1/logos/abc' } as Job, 'https://jobhot.vn/jobs/1');
    expect((ld.hiringOrganization as { logo?: string }).logo).toBe('https://jobhot.vn/api/v1/logos/abc');
});
