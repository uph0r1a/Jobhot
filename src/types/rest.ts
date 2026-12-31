// DTOs of the ASP.NET Core REST API (`/api/v1`). Every type here comes from the API's OpenAPI document (`npm run api:types`, TS-06).
// camelCase on the wire; dates are ISO strings.
import type * as api from '../lib/api.generated';
import type * as schemas from '../lib/apiSchemas';
import type { z } from '../lib/zod';

export type EmployerSummary = z.output<typeof schemas.employerSummary>;

export type EmployerJobSummary = z.output<typeof schemas.employerJobSummary>;

/** A full job (`GET /employer/jobs/{id}`). */
export type EmployerJobDetail = z.output<typeof schemas.employerJobDetail>;

/** Body of `POST /employer/jobs` and `PUT /employer/jobs/{id}` (PUT replaces: send every field). */
export type EmployerJobBody = api.EmployerJobBody;

export type Applicant = z.output<typeof schemas.applicant>;

/** `GET /categories` (public). */
export type CategoryOption = z.output<typeof schemas.category>;

// ---- administration ------------------------------------------------------------------------------------------------
export type AdminStatsDto = z.output<typeof schemas.adminStats>;

export type AdminUserRow = z.output<typeof schemas.adminUser>;

export type AdminJobRow = z.output<typeof schemas.adminJob>;

export type AdminCategoryRow = z.output<typeof schemas.adminCategory>;

// ---- inbox + audit trail -------------------------------------------------------------------------------------------
export type ContactMessage = z.output<typeof schemas.contactMessage>;

export type Rating = z.output<typeof schemas.rating>;

export type RatingSummary = z.output<typeof schemas.ratingSummary>;

export type AuditEntry = z.output<typeof schemas.auditEntry>;

export type JobDto = z.output<typeof schemas.job>;

export type JobDetailDto = z.output<typeof schemas.jobDetail>;

export interface PagedDto<T> {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
}

export type CategoryDto = z.output<typeof schemas.category>;

export type SavedJobDto = z.output<typeof schemas.savedJob>;

export type ApplicationDto = z.output<typeof schemas.application>;

export type LoginResponse = z.output<typeof schemas.login>;

export type ProfileDto = z.output<typeof schemas.profile>;

export type CompanyProfileDto = z.output<typeof schemas.companyProfile>;

/** `GET /api/v1/stats`: counts of what is really on the site (BUG-34). */
export type StatsDto = z.output<typeof schemas.siteStats>;

/** `GET /api/v1/ratings/featured` (FEAT-36, not built yet): site ratings the operator has chosen to publish. */
export type FeaturedRatingDto = z.output<typeof schemas.featuredRating>;

/** `GET /api/v1/billing` (FEAT-20, MIG-12). */
export type BillingViewDto = z.output<typeof schemas.billingView>;
