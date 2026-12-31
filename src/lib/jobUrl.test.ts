import { describe, expect, it } from 'vitest';
import { jobIdFromSlug, jobPath } from './jobUrl';

describe('job URLs (NEW-114d)', () => {
    it('spells a Vietnamese title in ASCII and ends with the id', () => {
        expect(jobPath({ id: 12, title: 'Frontend Developer' })).toBe('/viec-lam/frontend-developer-12');
        expect(jobPath({ id: 3, title: 'ĐÀO TẠO viên (Hà Nội) 🚀' })).toBe('/viec-lam/dao-tao-vien-ha-noi-3');
        expect(jobPath({ id: 3, title: 'Kế toán'.normalize('NFD') })).toBe('/viec-lam/ke-toan-3');
    });

    it('keeps long titles short, cut between words, and works with no usable letters', () => {
        const path = jobPath({ id: 5, title: 'tuyển dụng '.repeat(30) });
        expect(path.length).toBeLessThanOrEqual('/viec-lam/'.length + 80 + 2);
        expect(path).toMatch(/(tuyen|dung)-5$/);
        expect(jobPath({ id: 9, title: '🚀🚀' })).toBe('/viec-lam/9');
    });

    it('reads the id back from the end of the slug only', () => {
        expect(jobIdFromSlug('lap-trinh-vien-net-8-12')).toBe('12');
        expect(jobIdFromSlug('12')).toBe('12');
        expect(jobIdFromSlug('frontend-developer')).toBeNull();
        expect(jobIdFromSlug('frontend12')).toBeNull();
    });
});
