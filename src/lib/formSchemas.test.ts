import { describe, expect, it } from 'vitest';
import { companySchema, MAX_CV_SIZE, profileSchema, userEditSchema } from './formSchemas';
import { fieldErrors } from './zod';

const company = { name: 'Công ty A', website: '', email: '', phone: '', address: 'Hà Nội', description: 'Mô tả', taxCode: '' };
const profile = { name: 'An', email: '', phone: '', address: '', position: '', cvSize: 0 };

describe('form schemas (TS-08)', () => {
    it('accepts the company form and names every wrong field at once', () => {
        expect(fieldErrors(companySchema, company)).toEqual({});
        expect(Object.keys(fieldErrors(companySchema, { ...company, name: '  ', website: 'abc.vn', email: 'x', phone: '1'.repeat(21) }))).toEqual(['name', 'website', 'email', 'phone']);
    });

    it('applies the profile limits of the API, and the 5 MB CV limit', () => {
        expect(fieldErrors(profileSchema, { ...profile, cvSize: MAX_CV_SIZE })).toEqual({});
        expect(Object.keys(fieldErrors(profileSchema, { ...profile, name: 'a'.repeat(101), cvSize: MAX_CV_SIZE + 1 }))).toEqual(['name', 'cvSize']);
    });

    it('judges only the fields an administrator changed', () => {
        expect(fieldErrors(userEditSchema, { status: 'suspended' })).toEqual({});
        expect(Object.keys(fieldErrors(userEditSchema, { fullName: '', email: 'x' }))).toEqual(['fullName', 'email']);
    });
});
