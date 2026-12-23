import { expect, it } from 'vitest';
import { progress, blank } from './model';
it('counts trimmed fields and only one CV slot', () => {
    const p = { ...blank, name: '  ' };
    expect(progress(p, false).score).toBe(0);
    const filled = { ...p, name: 'Mai', phone: '123', email: 'mai@example.com', address: 'Hue', position: 'Designer', skills: 'Figma' };
    expect(progress(filled, true).score).toBe(88);
    expect(progress({ ...filled, bio: 'Hi' }, true).score).toBe(100);
    expect(progress({ ...filled, bio: 'Hi' }, false).missing).toEqual(['CV']);
});
