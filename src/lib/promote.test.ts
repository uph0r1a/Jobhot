import { afterEach, expect, it, vi } from 'vitest';
import { promote } from './promote';
const jobs = [4, 3, 2, 1].map((id) => ({ id, title: String(id), company: 'Company' }));
afterEach(() => {
    vi.unstubAllGlobals();
});
it('promotes matching jobs stably without adding absent jobs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([1, 3, 5])));
    const result = await promote(jobs);
    expect(fetch).toHaveBeenCalledWith('/api/v1/billing/featured', expect.anything());
    expect(result.map((j) => j.id)).toEqual([3, 1, 4, 2]);
    expect(result.map((j) => j.featured)).toEqual([true, true, false, false]);
});
it('preserves search if billing is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await promote(jobs)).toBe(jobs);
});
