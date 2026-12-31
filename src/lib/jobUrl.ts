// NEW-114d: public job addresses, /viec-lam/<title>-<id>. The id at the end is what finds the job; the words are for people and search engines and may go stale
// (a retitled job, an old link), so the job page replaces the address with the current one.
const MAX_SLUG = 80;

const slugify = (title: string): string => {
    const slug = title
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    if (slug.length <= MAX_SLUG) return slug;
    const cut = slug.slice(0, MAX_SLUG + 1);
    return cut.slice(0, cut.lastIndexOf('-') > 0 ? cut.lastIndexOf('-') : MAX_SLUG);
};

export const jobPath = (job: { id: number | string; title: string }): string => {
    const slug = slugify(job.title);
    return `/viec-lam/${slug ? `${slug}-` : ''}${job.id}`;
};

export const jobIdFromSlug = (slug: string): string | null => /(?:^|-)(\d+)$/.exec(slug)?.[1] ?? null;
