import { clearSession } from './auth';
import { announceMaintenance } from './maintenance';
import { REST_URL } from './config';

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

interface RestOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    query?: Record<string, QueryValue>;
    body?: unknown;
    /** Send the bearer token (default true: nearly every REST route needs it). */
    auth?: boolean;
    signal?: AbortSignal;
}

interface Problem {
    detail?: string;
    title?: string;
    code?: string;
}

const restQuery = (query: Record<string, QueryValue> = {}): string => {
    const parts = Object.entries(query)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);

    return parts.length > 0 ? `?${parts.join('&')}` : '';
};

const statusMessage = (status: number): string => {
    if (status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
    if (status === 503) return 'JobHot đang bảo trì. Vui lòng quay lại sau ít phút.';
    if (status === 429) return 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.';
    return EMPTY_BODY_MESSAGE;
};

/**
 * Calls a REST route. Resolves (never throws) to `{ ok, data, message, code, status, networkError, aborted }`.
 * A 401 on an authenticated call means the token is no longer valid: the stored session is cleared (BUG-30), which sends
 * the route guards back to the login page, and `message` says so.
 */
export const rest = async <T = unknown>(path: string, { method = 'GET', query, body, auth = true, signal }: RestOptions = {}): Promise<RestResult<T>> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = auth ? localStorage.getItem('token') : null;

    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
        const init: RequestInit = { method, headers };
        if (body !== undefined) init.body = JSON.stringify(body);
        if (signal) init.signal = signal;

        const response = await fetch(`${REST}${path}${restQuery(query)}`, init);
        const text = await response.text();

        let json: unknown = null;
        if (text) {
            try {
                json = JSON.parse(text);
            } catch {
                json = null;
            }
        }

        if (response.status === 401 && token) clearSession();
        if (response.status === 503) announceMaintenance();

        if (response.ok) {
            return { ok: true, data: (json ?? undefined) as T | undefined, message: undefined, code: undefined, status: response.status, networkError: false, aborted: false };
        }

        const problem = (json && typeof json === 'object' ? json : {}) as Problem;
        return {
            ok: false,
            data: undefined,
            message: problem.detail || statusMessage(response.status),
            code: problem.code,
            status: response.status,
            networkError: false,
            aborted: false,
        };
    } catch (error) {
        const aborted = error instanceof DOMException && error.name === 'AbortError';

        return { ok: false, data: undefined, message: aborted ? undefined : NETWORK_MESSAGE, code: undefined, status: 0, networkError: true, aborted };
    }
};

/** Pages of REST list endpoints. */
export interface Paged<T> {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
}

/** True when the token was rejected (the session has already been cleared by then). */
export const isAuthFailure = (result: { status: number }): boolean => result.status === 401;

export interface DownloadResult {
    ok: boolean;
    blob: Blob | undefined;
    fileName: string | undefined;
    message: string | undefined;
}

/** Fetches a binary REST response (a CV) with the bearer token — an `<a href>` cannot send the Authorization header. */
export const restDownload = async (path: string, signal?: AbortSignal): Promise<DownloadResult> => {
    const token = localStorage.getItem('token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
        const init: RequestInit = { headers };
        if (signal) init.signal = signal;

        const response = await fetch(`${REST}${path}`, init);
        if (response.status === 401 && token) clearSession();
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
        return { ok: false, blob: undefined, fileName: undefined, message: NETWORK_MESSAGE };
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
