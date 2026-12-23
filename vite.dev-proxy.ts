// MIG-07: where the dev server's `/api` proxy points, behind a flag.
//
//   VITE_API_URL   the origin of the back end to use while developing, e.g. http://127.0.0.1:8082 (the local .NET API, the default), https://staging.jobhot.example
//                  (a deployed staging API) or any other .NET instance. Unset = the local .NET API. It is read by the dev server only; no application code uses
//                  it, so it never ends up in a bundle. (VITE_API_BASE is a different thing: the base URL the BROWSER calls in a build, no proxy involved.)
//   JOBHOT_API     the name this setting had before MIG-07; still honoured when VITE_API_URL is not set.
//   PRODUCTION_API_ORIGINS   (optional, comma-separated) the same list scripts/preview-guard.mjs uses: a dev server refuses to proxy to one of them, because a
//                  developer's browser session would then write to production data.
//
// Anything but a plain http(s) origin stops the dev server with a message that names the setting; a half-understood target silently sending requests somewhere
// else is worse than not starting.
export const DEFAULT_DEV_API = 'http://127.0.0.1:8082';

type Source = Record<string, string | undefined>;
export interface DevApiTarget {
    /** The origin requests are forwarded to (no path, no trailing slash). */
    target: string;
    /** Which setting decided it. */
    via: 'VITE_API_URL' | 'JOBHOT_API' | 'default';
}

const first = (sources: Source[], name: string): string | undefined => {
    for (const source of sources) {
        const value = source[name]?.trim();
        if (value) return value;
    }
    return undefined;
};

const originOf = (text: string): string | undefined => {
    try {
        return new URL(text).origin.toLowerCase();
    } catch {
        return undefined;
    }
};

/** Sources are searched in order (pass the process environment before the .env files, as Vite does). Throws an Error with an actionable message. */
export const resolveDevApiTarget = (...sources: Source[]): DevApiTarget => {
    const flag = first(sources, 'VITE_API_URL');
    const legacy = first(sources, 'JOBHOT_API');
    const via: DevApiTarget['via'] = flag ? 'VITE_API_URL' : legacy ? 'JOBHOT_API' : 'default';
    const raw = flag ?? legacy ?? DEFAULT_DEV_API;

    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new Error(`${via} is not a URL ("${raw}"). Give the origin of the API, for example ${DEFAULT_DEV_API}.`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${via} must start with http:// or https:// (got "${raw}").`);
    if (url.username || url.password) throw new Error(`${via} must not contain a user name or password (the URL ends up in logs and screenshots).`);
    if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash)
        throw new Error(`${via} is an origin with no path, query or fragment (got "${raw}"): the proxy forwards /api/... unchanged, so write ${url.origin}.`);

    const production = (first(sources, 'PRODUCTION_API_ORIGINS') ?? '')
        .split(',')
        .map((entry) => originOf(entry.trim()))
        .filter((entry): entry is string => Boolean(entry));
    if (production.includes(url.origin.toLowerCase())) throw new Error(`${via} points at a production API origin (${url.origin}, PRODUCTION_API_ORIGINS). A dev server must not write to production.`);

    return { target: url.origin, via };
};
