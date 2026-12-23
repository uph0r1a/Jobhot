import { describe, expect, it } from 'vitest';
import { buildJobPostingLd, employmentType, parseSalaryVnd } from './jobPosting';

describe('parseSalaryVnd', () => {
    it.each([
        ['10-15 triệu', { min: 10_000_000, max: 15_000_000 }],
        ['8 - 12 triệu', { min: 8_000_000, max: 12_000_000 }],
        ['Từ 20 triệu', { min: 20_000_000, max: 20_000_000 }],
        ['1,5 - 2 triệu', { min: 1_500_000, max: 2_000_000 }],
    ])('reads %s', (text, range) => expect(parseSalaryVnd(text)).toEqual(range));

    it.each(['Thoả thuận', 'Cạnh tranh', '', undefined, null, '1000 - 2000 USD'])('gives no figure for %s', (text) => expect(parseSalaryVnd(text)).toBeNull());
});

describe('employmentType', () => {
    it.each([
        ['Full-time', 'FULL_TIME'],
        ['Part-time', 'PART_TIME'],
        ['Thực tập', 'INTERN'],
        ['Hợp đồng', 'CONTRACTOR'],
        ['Khác', undefined],
    ])('%s', (text, type) => expect(employmentType(text)).toBe(type));
});

describe('buildJobPostingLd', () => {
    const job = {
        id: 7,
        title: 'Lập trình viên',
        company: 'Công ty A',
        location: 'Hà Nội',
        salary: '10-15 triệu',
        work_type: 'Full-time',
        deadline: '2027-01-31',
        created_at: '2026-12-01 08:00:00',
        description: 'Mô tả <b>x</b>',
        responsibilities: 'Viết mã\nReview',
        requirements: 'React',
        benefits: '',
        company_website: 'https://a.example',
    };

    it('has the fields Google requires and the optional ones the job has', () => {
        const ld = buildJobPostingLd(job, 'https://jobhot.example/jobs/7');
        expect(ld).toMatchObject({
            '@context': 'https://schema.org',
            '@type': 'JobPosting',
            title: 'Lập trình viên',
            url: 'https://jobhot.example/jobs/7',
            datePosted: '2026-12-01',
            validThrough: '2027-01-31T23:59:59+07:00',
            employmentType: 'FULL_TIME',
            hiringOrganization: { name: 'Công ty A', sameAs: 'https://a.example' },
            jobLocation: { address: { addressLocality: 'Hà Nội', addressCountry: 'VN' } },
            baseSalary: { currency: 'VND', value: { minValue: 10_000_000, maxValue: 15_000_000, unitText: 'MONTH' } },
        });
    });

    it('escapes markup in the description and leaves out an empty benefits section', () => {
        const description = String(buildJobPostingLd(job, 'u').description);
        expect(description).toContain('&lt;b&gt;x&lt;/b&gt;');
        expect(description).toContain('<li>Viết mã</li><li>Review</li>');
        expect(description).not.toContain('Quyền lợi');
    });

    it('omits what it does not know instead of inventing it', () => {
        const ld = buildJobPostingLd({ id: 1, title: 'T', company: 'C', salary: 'Thoả thuận' }, 'u');
        expect(ld).not.toHaveProperty('baseSalary');
        expect(ld).not.toHaveProperty('validThrough');
        expect(ld).not.toHaveProperty('datePosted');
    });

    it('never links an unsafe company website', () => {
        const ld = buildJobPostingLd({ ...job, company_website: 'javascript:alert(1)' }, 'u');
        expect(ld.hiringOrganization).not.toHaveProperty('sameAs');
    });
});
