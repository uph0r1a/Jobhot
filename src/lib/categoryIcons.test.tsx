import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CATEGORY_ICON_OPTIONS, CategoryIcon, DEFAULT_CATEGORY_ICON, categoryIconOption } from './categoryIcons';

describe('category icons (UI-04)', () => {
    it('has unique lower-case keys that fit the VARCHAR(32) column, and a label for each', () => {
        const keys = CATEGORY_ICON_OPTIONS.map((option) => option.key);

        expect(new Set(keys).size).toBe(keys.length);
        for (const option of CATEGORY_ICON_OPTIONS) {
            expect(option.key).toMatch(/^[a-z][a-z0-9-]*$/);
            expect(option.key.length).toBeLessThanOrEqual(32);
            expect(option.label.length).toBeGreaterThan(0);
        }
        expect(new Set(CATEGORY_ICON_OPTIONS.map((option) => option.label)).size).toBe(keys.length);
        expect(keys).toContain(DEFAULT_CATEGORY_ICON);
    });

    it('falls back to the default for an empty, unknown or emoji value', () => {
        for (const value of [null, undefined, '', 'rocket', '💻']) expect(categoryIconOption(value).key).toBe(DEFAULT_CATEGORY_ICON);
        expect(categoryIconOption('code').key).toBe('code');
    });

    it('draws an svg that is hidden from assistive technology and writes no emoji or key text', () => {
        const { container } = render(<CategoryIcon icon="megaphone" />);

        expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
        expect(container.textContent).toBe('');
    });
});
