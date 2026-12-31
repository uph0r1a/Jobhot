import type { Job } from '../types/api';
import { nfc } from './format';
import { inlineHtml, listItems, richTextHtml } from './richText';

/** schema.org `JobPosting` for the job-detail page (UI-09), so search engines can show the job in their job listings. */

export interface SalaryRange {
    min: number;
    max: number;
}

const MILLION = 1_000_000;

/**
 * Reads the salary text employers type ("10-15 triệu", "Từ 20 triệu", "1.500 - 2.000 USD") into a VND range per month.
 * Anything that is not clearly a number of million VND ("Thoả thuận", "Cạnh tranh") gives `null`: a made-up figure is worse than none.
 */
export const parseSalaryVnd = (text: string | null | undefined): SalaryRange | null => {
    const value = nfc(text ?? '').toLowerCase();
    if (!/triệu|tr\b/.test(value)) return null;

    const numbers = [...value.matchAll(/\d+(?:[.,]\d+)?/g)].map((match) => Number(match[0].replace(',', '.')));
    const [first, second] = numbers;
    if (first === undefined || !Number.isFinite(first) || first <= 0) return null;

    const min = Math.round(first * MILLION);
    const max = second !== undefined && second >= first ? Math.round(second * MILLION) : min;
    return { min, max };
};

const EMPLOYMENT_TYPE: Array<[RegExp, string]> = [
    [/part/i, 'PART_TIME'],
    [/thực tập|intern/i, 'INTERN'],
    [/hợp đồng|contract|freelance/i, 'CONTRACTOR'],
    [/tạm thời|temporary/i, 'TEMPORARY'],
    [/full/i, 'FULL_TIME'],
];

export const employmentType = (workType: string | undefined): string | undefined => EMPLOYMENT_TYPE.find(([pattern]) => pattern.test(workType ?? ''))?.[1];

const section = (title: string, text: string | undefined): string => {
    const lines = listItems(text);
    return lines.length ? `<h3>${title}</h3><ul>${lines.map((line) => `<li>${inlineHtml(line)}</li>`).join('')}</ul>` : '';
};

const escapeHtml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Builds the structured data, leaving out every field the job does not have (Google rejects empty values). `url` is the page's own address. */
export const buildJobPostingLd = (job: Job, url: string): Record<string, unknown> => {
    const description = [
        job.description ? richTextHtml(nfc(job.description)) : '',
        section('Trách nhiệm công việc', job.responsibilities),
        section('Yêu cầu', job.requirements),
        section('Quyền lợi', job.benefits),
    ].join('');

    const salary = parseSalaryVnd(job.salary);
    const type = employmentType(job.work_type);
    const website = job.company_website && /^https?:\/\//i.test(job.company_website) ? job.company_website : undefined;

    const ld: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title: nfc(job.title),
        description: description || escapeHtml(nfc(job.title)),
        url,
        hiringOrganization: { '@type': 'Organization', name: nfc(job.company), ...(website && { sameAs: website }) },
        jobLocation: {
            '@type': 'Place',
            address: { '@type': 'PostalAddress', addressLocality: nfc(job.location ?? ''), addressCountry: 'VN' },
        },
    };

    if (job.created_at) ld.datePosted = job.created_at.slice(0, 10);
    if (job.deadline) ld.validThrough = job.deadline.length <= 10 ? `${job.deadline}T23:59:59+07:00` : job.deadline;
    if (type) ld.employmentType = type;
    if (job.category_name) ld.occupationalCategory = nfc(job.category_name);
    if (job.experience) ld.experienceRequirements = nfc(job.experience);
    if (salary) {
        ld.baseSalary = {
            '@type': 'MonetaryAmount',
            currency: 'VND',
            value: { '@type': 'QuantitativeValue', minValue: salary.min, maxValue: salary.max, unitText: 'MONTH' },
        };
    }
    // an uploaded logo (FEAT-09) is a path on our own site: search engines need the full address
    const logo = job.logo && new URL(job.logo, url).href;
    if (logo && /^https?:\/\//i.test(logo)) (ld.hiringOrganization as Record<string, unknown>).logo = logo;

    return ld;
};
