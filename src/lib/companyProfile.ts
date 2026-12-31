import type { CompanyProfileDto } from '../types/rest';

/** FEAT-28: the fields a company needs before it can post. The API enforces the same rule (EmployerService.IsComplete). */
export const isCompanyComplete = (profile: Partial<CompanyProfileDto>): boolean => !!(profile.company?.trim() && profile.address?.trim() && profile.bio?.trim());
