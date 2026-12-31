export const labels = { name: 'Họ và tên', position: 'Vị trí mong muốn', email: 'Email', phone: 'Số điện thoại', address: 'Địa chỉ', skills: 'Kỹ năng', bio: 'Giới thiệu bản thân' };
export type Profile = Record<keyof typeof labels, string>;
export const blank: Profile = { name: '', position: '', email: '', phone: '', address: '', skills: '', bio: '' };
export const fields = Object.keys(labels) as (keyof Profile)[];
export function progress(profile: Profile, hasCv: boolean) {
    const missing = fields.filter((k) => !profile[k].trim()).map((k) => labels[k]);
    if (!hasCv) missing.push('CV');
    return { score: Math.round(100 * (1 - missing.length / (fields.length + 1))), missing };
}
export const templates = ['Hiện đại', 'Tối giản', 'Thanh lịch'];
export type Cv = Profile & { id: string; title: string; updated: number; template: number; work: string; education: string; photo: boolean };
export type Library = { items: Cv[]; primary: string };
export const emptyLibrary: Library = { items: [], primary: '' };
export function validProfile(p: Profile) {
    return p && fields.every((k) => typeof p[k] === 'string' && p[k].length <= 3000);
}
export function validLibrary(lib: Library) {
    return (
        lib &&
        typeof lib.primary === 'string' &&
        Array.isArray(lib.items) &&
        lib.items.length <= 50 &&
        lib.items.every(
            (c) =>
                validProfile(c) &&
                [c.id, c.title, c.work, c.education].every((s) => typeof s === 'string' && s.length <= 5000) &&
                [0, 1, 2].includes(c.template) &&
                Number.isFinite(c.updated) &&
                typeof c.photo === 'boolean',
        )
    );
}

/** The CV drafts live in this browser only, one entry per account (FEAT-19). `null`: the stored value cannot be read. */
export const libraryKey = (owner: string) => 'jobhot:cv:v1:' + owner.trim().toLowerCase();
export function readLibrary(owner: string): Library | null {
    try {
        const raw = localStorage.getItem(libraryKey(owner));
        if (!raw) return emptyLibrary;
        const saved = JSON.parse(raw);
        return validLibrary(saved) ? saved : null;
    } catch {
        return null;
    }
}
