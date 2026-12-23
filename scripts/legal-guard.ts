// SEC-20 / GO-07: a PRODUCTION build must not go live with the legal pages missing who the operator is.
//
// Runs as `prebuild`. Preview, staging and local builds are not blocked (the pages then show "[chưa được cấu hình]" on purpose so the gap is visible).
// A production build is one the host marks so: VERCEL_ENV=production, Netlify CONTEXT=production, or DEPLOY_ENV=production|prod.
// It reads the process environment and the .env files Vite would read (VITE_* only).
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REQUIRED = ['VITE_OPERATOR_NAME', 'VITE_OPERATOR_ADDRESS', 'VITE_PRIVACY_EMAIL'];
const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local'];

export const isProductionBuild = (env: any) => ['production', 'prod'].includes(env.DEPLOY_ENV ?? '') || env.VERCEL_ENV === 'production' || env.CONTEXT === 'production';

export const parseOperatorVars = (text: any) => {
    const out: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        const match = /^\s*(?:export\s+)?(VITE_OPERATOR_NAME|VITE_OPERATOR_ADDRESS|VITE_PRIVACY_EMAIL)\s*=\s*(.*?)\s*$/.exec(line);
        if (!match) continue;
        let value = match[2];
        const quote = value[0];
        if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) value = value.slice(1, -1);
        else value = value.replace(/\s+#.*$/, '');
        out[match[1]] = value;
    }
    return out;
};

/** Returns the problems (empty = fine). `env` already holds the merged values. */
export const checkLegal = (env: any) => {
    if (!isProductionBuild(env)) return [];
    const problems = [];
    for (const name of REQUIRED) {
        if ((env[name] ?? '').trim() === '') problems.push(`${name} is not set: /privacy and /terms would show "[chưa được cấu hình]" instead of the operator's details.`);
    }
    const email = (env.VITE_PRIVACY_EMAIL ?? '').trim();
    if (email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push(`VITE_PRIVACY_EMAIL is not an e-mail address (got "${email}").`);
    return problems;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const merged = {};
    for (const file of ENV_FILES) if (existsSync(file)) Object.assign(merged, parseOperatorVars(readFileSync(file, 'utf8')));
    const env = {
        ...merged,
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('VITE_OPERATOR') || key === 'VITE_PRIVACY_EMAIL' || ['DEPLOY_ENV', 'VERCEL_ENV', 'CONTEXT'].includes(key))),
    };
    const problems = checkLegal(env);
    if (problems.length > 0) {
        console.error('legal-guard: refusing a production build without the operator details the legal pages need (SEC-20):');
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exit(1);
    }
    console.log(isProductionBuild(env) ? 'legal-guard: production build has the operator details - OK.' : 'legal-guard: not a production build - nothing to check.');
}
