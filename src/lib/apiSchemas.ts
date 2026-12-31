import * as api from './api.generated';
import { z } from './zod';

/**
 * The names the app uses for what `/api/v1` answers. The shapes are generated from the API's own OpenAPI document (`api.generated.ts`, TS-06), and
 * `rest`, `useRest` and `restAll` check each body against them (TS-08). Fields the server adds later are ignored.
 */

const page = <T extends z.ZodMiniType>(item: T) => z.object({ items: z.array(item), page: z.int(), pageSize: z.int(), total: z.int() });
const pages = new WeakMap<z.ZodMiniType, z.ZodMiniType>();

/** One page of a list. The same schema object every time for the same item: `useRest` re-fetches when its schema changes. */
export const paged = <T extends z.ZodMiniType>(item: T): ReturnType<typeof page<T>> => {
    let schema = pages.get(item) as ReturnType<typeof page<T>> | undefined;
    if (!schema) pages.set(item, (schema = page(item)));
    return schema;
};

export const job = api.jobDto;
export const jobs = z.array(job);
/** A row of a public list (NEW-108): the long text comes only with `jobDetail`. */
export const jobSummary = api.jobSummaryDto;
export const jobDetail = api.jobDetailDto;
export const category = api.categoryDto;
export const siteStats = api.statsDto;

/** `GET /ratings/featured` (FEAT-22). */
export const featuredRating = api.featuredRatingDto;
export const featuredRatings = z.array(featuredRating);

export const sessionUser = api.userDto;
export const login = api.loginResponse;
export const resetVerification = api.verifyOtpResponse;

export const profile = api.profileDto;
export const savedJob = api.savedJobDto;
export const application = api.applicationDto;
export const jobState = api.jobStateDto;
export const session = api.sessionDto;
export const email = api.emailDto;

export const companyProfile = api.employerCompanyDto;
export const employerSummary = api.employerSummaryDto;
export const employerJobSummary = api.employerJobSummaryDto;
export const employerJobDetail = api.jobDto;
export const applicant = api.applicantDto;

export const adminStats = api.adminStatsDto;
export const adminAnalytics = api.adminAnalyticsDto;
export const companySummary = api.companySummaryDto;
export const companySummaries = z.array(companySummary);
export const publicCompany = api.companyProfileDto;
export const adminUser = api.adminUserDto;
export const adminJob = api.adminJobDto;
export const adminCategory = api.adminCategoryDto;
export const contactMessage = api.contactMessageDto;
export const rating = api.ratingDto;
export const ratingSummary = api.ratingSummaryDto;
export const auditEntry = api.auditEntryDto;

export const thread = api.conversation;
export const chatMessage = api.chatMessage;
export const chatMessages = z.array(chatMessage);

export const billingView = api.billingView;
export const checkout = api.purchaseResponse;
export const featuredJobIds = z.array(z.int());

/** `GET /me/saved-searches` (FEAT-15). */
export const savedSearches = z.array(api.savedSearchDto);
