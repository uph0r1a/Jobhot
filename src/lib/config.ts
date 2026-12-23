// The one place that reads public, build-time settings (VER-04). Everything here ends up in the browser bundle, so only
// VITE_* values belong in it and never a secret: `scripts/env-guard.mjs` (the `prebuild` step) fails a build that tries.

/** The ASP.NET Core REST API (`/api/v1`), also relative by default. Set `VITE_API_BASE` to a full URL to bypass the proxy. */
const REST_API_PATH = '/api/v1';

// Callers append paths that start with "/" (`${REST_URL}/employer/jobs`), so a trailing slash in the setting
// ("https://api.example.com/api/v1/") would produce "//employer/jobs"; drop it here (VER-02).
const fromEnv = (value: string | undefined, fallback: string): string => {
    const trimmed = (value ?? '').trim().replace(/\/+$/, '');
    return trimmed === '' ? fallback : trimmed;
};

export const REST_URL = fromEnv(import.meta.env.VITE_API_BASE, REST_API_PATH);

/** Social sign-in providers the sign-in pages may offer (UI-10). The back end endpoint is FEAT-18, so none is offered until the operator lists it. */
export const SOCIAL_PROVIDER_IDS = ['google', 'facebook', 'zalo'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDER_IDS)[number];

/** `VITE_SOCIAL_PROVIDERS="google,zalo"` → `['google', 'zalo']`; unknown names and repeats are dropped, so a typo cannot create a dead button. */
export const parseSocialProviders = (value: string | undefined): SocialProvider[] => {
    const wanted = (value ?? '').split(',').map((item) => item.trim().toLowerCase());
    return SOCIAL_PROVIDER_IDS.filter((id) => wanted.includes(id));
};

export const SOCIAL_PROVIDERS = parseSocialProviders(import.meta.env.VITE_SOCIAL_PROVIDERS);
