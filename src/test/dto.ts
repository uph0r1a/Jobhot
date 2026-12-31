// Complete response bodies for mocks, typed from the generated schemas (TS-06): when the API's shape changes, these stop compiling.
import type * as api from '../lib/api.generated';
import type { z } from '../lib/zod';

type Job = z.output<typeof api.jobDto>;
type SavedJob = z.output<typeof api.savedJobDto>;
type Profile = z.output<typeof api.profileDto>;

export const jobDto = <T extends Partial<Job>>(fields: T) => ({
    id: 1,
    title: 'Job',
    company: 'ACME',
    logo: null,
    location: '',
    workType: '',
    level: '',
    salary: null,
    requiresCv: false,
    description: null,
    requirements: null,
    benefits: null,
    responsibilities: null,
    quantity: null,
    gender: null,
    experience: null,
    companyInfo: { website: null, size: null, field: null, address: null, description: null },
    companyVerified: false,
    categoryId: null,
    categoryName: null,
    categoryIcon: null,
    applicants: null,
    deadline: null,
    isOpen: true,
    daysLeft: null,
    status: 'active' as Job['status'],
    createdAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: 'VND',
    salaryNegotiable: false,
    workMode: null,
    ...fields,
});

export const savedJobDto = <T extends Partial<SavedJob>>(fields: T) => ({
    jobId: 1,
    savedAt: null,
    daysLeft: null,
    listId: null,
    title: 'Job',
    company: 'ACME',
    location: '',
    salary: null,
    requiresCv: false,
    workType: '',
    level: '',
    logo: null,
    deadline: null,
    ...fields,
});

export const profileDto = (fields: Partial<Profile>): Profile => ({
    id: 1,
    fullName: 'An',
    email: 'an@example.com',
    phone: null,
    dob: null,
    gender: null,
    address: null,
    position: null,
    experience: null,
    skills: null,
    industry: null,
    bio: null,
    education: null,
    avatar: null,
    cvName: null,
    ...fields,
});
