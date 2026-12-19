import { describe, expect, it } from 'vitest';
import { LEVELS, WORK_TYPES, isLevel, isWorkType, type Level, type WorkType } from './api';

describe('shared vocabulary (TS-07)', () => {
    it('lists every value the job form offers, with no duplicates', () => {
        expect([...WORK_TYPES]).toEqual(['Full-time', 'Part-time', 'Freelancer', 'Thực tập']);
        expect([...LEVELS]).toEqual(['Thực tập sinh', 'Nhân viên', 'Senior', 'Trưởng nhóm', 'Manager', 'Giám đốc']);
        expect(new Set(WORK_TYPES).size).toBe(WORK_TYPES.length);
        expect(new Set(LEVELS).size).toBe(LEVELS.length);
    });

    it('narrows free text from the API to the unions', () => {
        const fromApi: string = 'Part-time';
        expect(isWorkType(fromApi)).toBe(true);
        if (isWorkType(fromApi)) {
            const typed: WorkType = fromApi;
            expect(typed).toBe('Part-time');
        }
        const level: string = 'Senior';
        if (isLevel(level)) {
            const typed: Level = level;
            expect(typed).toBe('Senior');
        }
    });

    it('rejects legacy text, near misses, other cases and non-strings', () => {
        for (const value of ['Seasonal', 'Intern', 'full-time', 'Full-time ', '', null, undefined, 3, ['Full-time']]) expect(isWorkType(value), String(value)).toBe(false);
        for (const value of ['senior', 'Junior', '', null, undefined, {}]) expect(isLevel(value), String(value)).toBe(false);
        // A level is not a work type and the other way round.
        expect(isWorkType('Senior')).toBe(false);
        expect(isLevel('Full-time')).toBe(false);
    });
});
