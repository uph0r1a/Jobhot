// VER-04: everything prefixed VITE_ is copied into the public JavaScript bundle, so it must never hold a secret.
//
// Runs as `prebuild` (with preview-guard.mjs). It looks at the VITE_* variables of the process environment and of the .env files
// Vite would read, and fails the build when
//   - a name says it is a secret (SECRET, PASSWORD, TOKEN, PRIVATE, CREDENTIAL, API_KEY, ...), or a value looks like one
//     (a JWT, a PEM block, a URL with a password, a connection string with Password=), or
//   - VITE_API_BASE is neither a relative path (`/api/v1`) nor an absolute http(s) URL without credentials.
// Real exceptions (a public site key, say) are listed by name in ALLOW_VITE_VARS (comma-separated).
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SECRET_NAME = /(SECRET|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|TOKEN|API[_-]?KEY|ACCESS[_-]?KEY|CONNECTION[_-]?STRING|SIGNING[_-]?KEY|HASH[_-]?KEY)/i;
const SECRET_VALUE = [
    { test: /^eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]*/, why: 'looks like a JWT' },
    { test: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: 'contains a private key' },
    { test: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i, why: 'is a URL with a password in it' },
    { test: /\b(password|pwd)\s*=\s*[^;\s]+/i, why: 'looks like a connection string with a password' },
];
const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local', '.env.development', '.env.development.local'];

/** Minimal dotenv reader: KEY=VALUE lines, optional quotes, `#` comments. Only VITE_* keys are returned. */
export const parseEnvFile = (text: any) => {
    const out: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        const match = /^\s*(?:export\s+)?(VITE_[A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
        if (!match) continue;
        let value = match[2];
        const quote = value[0];
        if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) value = value.slice(1, -1);
        else value = value.replace(/\s+#.*$/, '');
        out[match[1]] = value;
    }
    return out;
};

const isUrlWithoutCredentials = (value: any) => {
    try {
        const url = new URL(value);
        return (url.protocol === 'https:' || url.protocol === 'http:') && url.username === '' && url.password === '';
    } catch {
        return false;
    }
};

/** Returns the list of problems (empty = fine). `publicVars` is `{ VITE_X: 'value' }`, `allow` a list of exempt names. */
export const checkPublicEnv = (publicVars: Record<string, unknown>, allow: string[] = []) => {
    const problems: string[] = [];
    const exempt = new Set(allow);
    for (const [name, raw] of Object.entries(publicVars)) {
        if (!name.startsWith('VITE_')) continue;
        const value = String(raw ?? '');
        if (!exempt.has(name)) {
            if (SECRET_NAME.test(name))
                problems.push(
                    `${name}: the name says this is a secret, but every VITE_ variable is shipped to the browser. Keep it on the server (or list ${name} in ALLOW_VITE_VARS if it is public).`,
                );
            const hit = SECRET_VALUE.find((rule) => rule.test.test(value));
            if (hit) problems.push(`${name}: the value ${hit.why}; every VITE_ variable is shipped to the browser.`);
        }
        if (name === 'VITE_API_BASE' && value.trim() !== '') {
            const v = value.trim();
            const relative = v.startsWith('/') && !v.startsWith('//') && !/\s/.test(v);
            if (!relative && !isUrlWithoutCredentials(v)) problems.push(`${name} must be a relative path such as /api/v1 or an absolute http(s) URL without credentials (got "${v}").`);
        }
    }
    return problems;
};

/** The VITE_* variables a build would see: .env files first, the process environment wins (as in Vite). */
export const collectPublicVars = (env: Record<string, unknown>, readFile = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '')) => {
    const vars: Record<string, unknown> = {};
    for (const file of ENV_FILES) Object.assign(vars, parseEnvFile(readFile(file)));
    for (const [name, value] of Object.entries(env)) if (name.startsWith('VITE_')) vars[name] = value;
    return vars;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const allow = (process.env.ALLOW_VITE_VARS ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
    const vars = collectPublicVars(process.env);
    const problems = checkPublicEnv(vars, allow);
    if (problems.length > 0) {
        console.error('env-guard: refusing to build, a public (VITE_*) variable looks wrong (VER-04):');
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exit(1);
    }
    console.log(`env-guard: ${Object.keys(vars).length} public VITE_* variable(s) checked - OK.`);
}
