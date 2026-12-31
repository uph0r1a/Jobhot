import i18n, { englishEnabled, errorMessage } from '../i18n';
import { paged } from './apiSchemas';
import { CLIENT_HEADERS, expireSession, getSession } from './auth';
import { announceMaintenance } from './maintenance';
import { REST_URL } from './config';
import { reportError } from './errorReporting';
import type { z } from './zod';

const INVALID_MESSAGE = 'Phản hồi không hợp lệ.';
const EMPTY_BODY_MESSAGE = 'Máy chủ gặp lỗi. Vui lòng thử lại sau.';
const NETWORK_MESSAGE = 'Không thể kết nối tới máy chủ. Kiểm tra mạng và thử lại.';

type QueryValue = string | number | boolean | null | undefined;

// ---- REST (/api/v1) ------------------------------------------------------------------------------------------------
// The ASP.NET Core API's own contract: plain JSON bodies, status codes that mean what they say, and RFC 7807 problem
// documents (`{ detail, code }`) for errors. Every screen calls the back end through here.

/** REST base (`/api/v1`); see `config.ts` (VITE_API_BASE or a same-origin path). */
export const REST = REST_URL;

export interface RestResult<T> {
    ok: boolean;
    data: T | undefined;
    /** Human-readable reason, already in Vietnamese when it comes from the API. */
    message: string | undefined;
    /** Stable machine-readable error code from the API (e.g. `job.has_applications`). */
    code: string | undefined;
    status: number;
    networkError: boolean;
    aborted: boolean;
}

interface RestOptions<T = unknown> {
    /** What a successful body must look like (`apiSchemas.ts`); the result's type comes from it. A body that does not fit is a failure (`response.invalid`). */
    schema?: z.ZodMiniType<T> | undefined;
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    query?: Record<string, QueryValue>;
    body?: unknown;
    /** False for calls that need no session (login, register): a 401 from them is a wrong password, not an expired session. Default true. */
    auth?: boolean;
    signal?: AbortSignal;
}

interface Problem {
    detail?: string;
    title?: string;
    code?: string;
}

// NEW-124: what the user types is sent precomposed; the server does the same for any other client. Secrets go as typed.
const SECRET = /password|token|secret|otp|code$|^auth$|p256dh|endpoint|credential|signature/i;
export const nfcReplacer = (key: string, value: unknown): unknown => (typeof value === 'string' && !SECRET.test(key) ? value.normalize('NFC') : value);

const restQuery = (query: Record<string, QueryValue> = {}): string => {
    const parts = Object.entries(query)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(nfcReplacer(key, String(value))))}`);

    return parts.length > 0 ? `?${parts.join('&')}` : '';
};

const statusMessage = (status: number): string => {
    if (status === 401) return i18n.t('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    if (status === 403) return i18n.t('Bạn không có quyền thực hiện thao tác này.');
    if (status === 503) return i18n.t('JobHot đang bảo trì. Vui lòng quay lại sau ít phút.');
    if (status === 429) return i18n.t('Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.');
    return i18n.t(EMPTY_BODY_MESSAGE);
};

/**
 * Calls a REST route. Resolves (never throws) to `{ ok, data, message, code, status, networkError, aborted }`.
 * A 401 on an authenticated call means the session is no longer valid: the stored session is cleared (BUG-30), which sends
 * the route guards back to the login page, and `message` says so.
 */
export const rest = async <T = unknown>(path: string, { method = 'GET', query, body, auth = true, signal, schema }: RestOptions<T> = {}): Promise<RestResult<T>> => {
    // The session is an HttpOnly cookie the browser attaches (SEC-10); X-JobHot-Client selects it on the API and doubles as the CSRF header.
    const headers: Record<string, string> = { Accept: 'application/json', ...CLIENT_HEADERS };
    // FEAT-24: the server writes to a guest (sign-up, password reset) in the language of the screen.
    if (englishEnabled) headers['Accept-Language'] = i18n.language;
    const hadSession = auth && getSession().isLoggedIn;

    // A FormData body is a file upload (API-06): the browser writes multipart/form-data and its boundary itself.
    const form = body instanceof FormData ? body : undefined;
    if (body !== undefined && !form) headers['Content-Type'] = 'application/json';

    try {
        const init: RequestInit = { method, headers, credentials: 'include' };
        if (body !== undefined) init.body = form ?? JSON.stringify(body, nfcReplacer);
        if (signal) init.signal = signal;

        const response = await fetch(`${REST}${path}${restQuery(query)}`, init);
        const text = await response.text();

        let json: unknown;
        try {
            json = JSON.parse(text);
        } catch {
            // Left undefined: no body, or one that is not JSON.
        }

        if (response.status === 401 && hadSession) expireSession();
        if (response.status === 503) announceMaintenance();

        if (response.ok) {
            let data = (json ?? undefined) as T | undefined;
            // NEW-162: a page from the SPA fallback is not a success. Only 201, 202 and 204 are sent without a body.
            const unread = json === undefined && (text || response.status === 200);
            if (schema || unread) {
                const checked = unread ? undefined : schema!.safeParse(json);
                if (!checked?.success) {
                    // Names the route and field only, never a value: the report must not carry personal data.
                    const where = checked?.error.issues[0]?.path.join('.') || 'body';
                    reportError(new Error(`invalid response: ${method} ${path.replace(/\d+/g, ':id')} at ${where}`));
                    return { ok: false, data: undefined, message: i18n.t(INVALID_MESSAGE), code: 'response.invalid', status: response.status, networkError: false, aborted: false };
                }
                data = checked.data;
            }
            return { ok: true, data, message: undefined, code: undefined, status: response.status, networkError: false, aborted: false };
        }

        const problem = (json && typeof json === 'object' ? json : {}) as Problem;
        return {
            ok: false,
            data: undefined,
            message: errorMessage(problem.code, problem.detail || statusMessage(response.status)),
            code: problem.code,
            status: response.status,
            networkError: false,
            aborted: false,
        };
    } catch (error) {
        const aborted = error instanceof DOMException && error.name === 'AbortError';

        return { ok: false, data: undefined, message: aborted ? undefined : i18n.t(NETWORK_MESSAGE), code: undefined, status: 0, networkError: true, aborted };
    }
};

/** Pages of REST list endpoints. */
export interface Paged<T> {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
}

const ALL_PAGE_SIZE = 100;
const ALL_MAX_PAGES = 20;

/**
 * Every row of a paged list (API-01), for a drop-down or an id set that needs all of them: follows `total` page by page, 100 rows at a time and at most 20
 * pages (2000 rows). Stops at the first failed page and returns that failure. Screens that SHOW a list page it with `rest` and a pager instead.
 */
export const restAll = async <T>(path: string, schema: z.ZodMiniType<T>, { query, auth = true, signal }: Pick<RestOptions, 'query' | 'auth' | 'signal'> = {}): Promise<RestResult<T[]>> => {
    const pageSchema = paged(schema) as unknown as z.ZodMiniType<Paged<T>>;
    const items: T[] = [];
    let last: RestResult<Paged<T>> | undefined;

    for (let page = 1; page <= ALL_MAX_PAGES; page += 1) {
        last = await rest(path, { schema: pageSchema, query: { ...query, page, pageSize: ALL_PAGE_SIZE }, auth, ...(signal ? { signal } : {}) });
        if (!last.ok) return { ...last, data: undefined };
        items.push(...last.data!.items);
        if (last.data!.items.length === 0 || items.length >= last.data!.total) break;
    }

    return { ...last!, data: items };
};

/** True when the session was rejected (it has already been cleared by then). */
export const isAuthFailure = (result: { status: number }): boolean => result.status === 401;

export interface DownloadResult {
    ok: boolean;
    blob: Blob | undefined;
    fileName: string | undefined;
    message: string | undefined;
}

/** Fetches a binary REST response (a CV) with the session cookie; a plain `<a href>` would also send it but cannot show an error or name the file. */
export const restDownload = async (path: string, signal?: AbortSignal): Promise<DownloadResult> => {
    const hadSession = getSession().isLoggedIn;

    try {
        const init: RequestInit = { headers: { ...CLIENT_HEADERS }, credentials: 'include' };
        if (signal) init.signal = signal;

        const response = await fetch(`${REST}${path}`, init);
        if (response.status === 401 && hadSession) expireSession();
        if (response.status === 503) announceMaintenance();

        if (!response.ok) {
            let detail: string | undefined;
            try {
                detail = ((await response.json()) as Problem).detail;
            } catch {
                detail = undefined;
            }
            return { ok: false, blob: undefined, fileName: undefined, message: detail || statusMessage(response.status) };
        }

        const disposition = response.headers.get('Content-Disposition') ?? '';
        const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
        const plain = /filename="?([^";]+)"?/i.exec(disposition)?.[1];

        let fileName: string | undefined;
        try {
            fileName = encoded ? decodeURIComponent(encoded) : plain;
        } catch {
            fileName = plain;
        }

        return { ok: true, blob: await response.blob(), fileName, message: undefined };
    } catch {
        return { ok: false, blob: undefined, fileName: undefined, message: i18n.t(NETWORK_MESSAGE) };
    }
};

/** Saves a blob through a temporary link. */
export const saveBlob = (blob: Blob, fileName: string): void => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
