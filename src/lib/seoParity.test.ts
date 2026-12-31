import { describe, expect, it } from 'vitest';
import cases from '../../backend/tests/contract/seo-cases.json';
import { buildJobPostingLd } from './jobPosting';
import { jobPath } from './jobUrl';

// FEAT-34: the API builds the crawler page with its own copy of these rules (backend/src/JobHot.Application/Seo). SeoTests.cs reads the same file.
describe('SEO parity fixture', () => {
    it.each(cases)('job $job.id', ({ job, path, ld }) => {
        expect(jobPath(job)).toBe(path);
        expect(buildJobPostingLd(job as never, `https://jobhot.vn${path}`)).toEqual(ld);
    });
});
