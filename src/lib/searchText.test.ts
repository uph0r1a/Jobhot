import { describe, expect, it } from 'vitest';
import { fold, matchesText, suggest } from './searchText';

describe('accent-insensitive search (FEAT-08)', () => {
    it('folds Vietnamese marks, đ included, in either Unicode form', () => {
        expect(fold('Đà Nẵng')).toBe('da nang');
        expect(fold('Kế toán'.normalize('NFD'))).toBe('ke toan');
    });

    it('needs every word, anywhere in any field', () => {
        expect(matchesText('ke toan ha noi', 'Kế toán trưởng', null, 'Hà Nội')).toBe(true);
        expect(matchesText('ke toan hue', 'Kế toán trưởng', 'Hà Nội')).toBe(false);
        expect(matchesText('', 'x')).toBe(true);
    });

    it('suggests from two letters, prefix matches first, without repeats', () => {
        const words = ['Lập trình viên', 'Trình dược viên', 'Trình dược viên', 'Kế toán'];
        expect(suggest('t', words)).toEqual([]);
        expect(suggest('trinh', words)).toEqual(['Trình dược viên', 'Lập trình viên']);
    });
});
