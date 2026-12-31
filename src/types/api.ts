// Hand-written view types used by the screens; `lib/jobs.ts` and the pages convert the REST DTOs into them (TODO §8). Replace with generated types once the .NET OpenAPI spec exists.

export type Role = 'user' | 'employer' | 'admin';
/** Value sent when registering; the API stores it as `user` / `employer`. */
export type RegisterRole = 'job_seeker' | 'employer';
export type JobStatus = 'pending' | 'active' | 'closed' | 'rejected';
export type ApplicationStatus = 'new' | 'reviewing' | 'shortlisted' | 'interview' | 'hired' | 'rejected' | 'withdrawn';
export type UserStatus = 'active' | 'suspended';

// Vocabulary of the job form and the filters (TODO TS-07). The lists are the single source: the unions are derived from them, so a list and its type cannot drift.
// `jobs.work_type` / `jobs.level` are free text (VARCHAR 50) that the API does not validate yet (BUG-12), so a value *read* from the API can be outside
// these unions: DTO fields stay `string` and are narrowed with `isWorkType` / `isLevel`. Values the app *offers* come from these lists.
export const WORK_TYPES = ['Full-time', 'Part-time', 'Freelancer', 'Thực tập'] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export const LEVELS = ['Thực tập sinh', 'Nhân viên', 'Senior', 'Trưởng nhóm', 'Manager', 'Giám đốc'] as const;
export type Level = (typeof LEVELS)[number];

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);
export const isWorkType = (value: unknown): value is WorkType => isOneOf(WORK_TYPES, value);
export const isLevel = (value: unknown): value is Level => isOneOf(LEVELS, value);

export interface RelatedJob {
  id: number | string;
  title: string;
  company: string;
  location?: string;
  salary?: string;
}

export interface Job {
    /** Saved-jobs page only (NEW-155): the private list this bookmark is in. */
    list_id?: number | null;
  featured?: boolean;
  id: number | string;
  title: string;
  company: string;
  logo?: string | null;
  location?: string;
  work_type?: string;
  level?: string;
  salary?: string;
  /** The upper end of a VND salary, for sorting; absent when the posting gives no number. */
  salary_value?: number;
  /** The VND range as posted, for the salary filter; either end can be open. */
  salary_min?: number;
  salary_max?: number;
  deadline?: string | null;
  /** The server's answer to "is this posting open today" (NEW-107); absent on records built without it. */
  is_open?: boolean;
  /** Days left to apply as the server counted them (BUG-16): 1 = closes tonight, 0 = passed, null = no deadline. */
  days_left?: number | null | undefined;
  status?: JobStatus;
  created_at?: string;
  category_name?: string;
  description?: string;
  requirements?: string;
  benefits?: string;
  responsibilities?: string;
  quantity?: number | string | null;
  requires_cv?: boolean;
  gender?: string;
    work_mode?: string | undefined;
  experience?: string;
  company_size?: string;
  company_field?: string;
  company_address?: string;
  company_website?: string;
  company_verified?: boolean;
  company_description?: string;
  related_jobs?: RelatedJob[];
}

export interface Category {
  label: string;
  icon?: string;
  count: number;
}

export interface JobStatusFlags {
  applied: boolean;
  saved: boolean;
}

/** One application on the Applications page. */
export interface AppliedJob {
  /** FEAT-11: the posting is closed or removed. */
  closed?: boolean;
  id: number | string;
  job_id: number | string;
  status: ApplicationStatus;
  applied_at?: string;
  title: string;
  company: string;
  logo?: string | null;
  location?: string;
  salary?: string;
  /** FEAT-03: status changes, oldest first. */
  history?: { status: ApplicationStatus; at: string }[];
  unread?: boolean;
  /** NEW-236: false when there is no thread to open. */
  canMessage?: boolean;
}

