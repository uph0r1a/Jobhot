import { PathOrFileDescriptor } from 'fs';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// API-02 / GO-02 (security-review "authorisation"): who may call each route is written in the endpoint files, so this guard reads them. Every route that is not on the
// public list must sit behind a role check against the database (RequireRole or a RequireRoleFilter group: the SeekerOnly, EmployerOnly and AdminOnly of this code base),
// the role must be the one the table below expects, and a handler that acts on a record must hand the signed-in user's id to the service next to the record's id, so a
// query is always scoped to its owner (an employer reaches only their own jobs and applicants, a seeker only their own applications and saved jobs; anyone else gets the
// same 404 as for a record that does not exist). A new route that skips either fails here before it can ship. The C# itself is exercised by P0SecurityTests and the
// application tests when the .NET suite runs.
const root = process.cwd();
const apiDir = join(root, 'backend/src/JobHot.Api');

const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : sources(join(dir, entry.name));
        return entry.name.endsWith('.cs') ? [join(dir, entry.name)] : [];
    });

/** The end of the C# statement that starts at `from`: the first `;` outside brackets, string literals and comments. */
const statementEnd = (text: string | any[], from: any) => {
    let depth = 0;
    for (let i = from; i < text.length; i += 1) {
        const c = text[i];
        if (c === '/' && text[i + 1] === '/') {
            while (i < text.length && text[i] !== '\n') i += 1;
        } else if (c === '"') {
            const verbatim = text[i - 1] === '@' || text[i - 2] === '@';
            for (i += 1; i < text.length; i += 1) {
                if (!verbatim && text[i] === '\\') i += 1;
                else if (text[i] === '"') break;
            }
        } else if ('([{'.includes(c)) depth += 1;
        else if (')]}'.includes(c)) depth -= 1;
        else if (c === ';' && depth <= 0) return i + 1;
    }
    return text.length;
};

const rolesIn = (text: string) => [...text.matchAll(/UserRole\.(\w+)/g)].map((match) => match[1]).sort();

/** Groups (`var x = parent.MapGroup("/p")`) that carry a role filter, and every route with the roles that guard it. */
const analyse = (text: string) => {
    const groups = new Map();
    for (const match of text.matchAll(/var\s+(\w+)\s*=\s*\w+\.MapGroup\("[^"]*"\)/g)) groups.set(match[1], { roles: null });
    for (const [name, group] of groups) {
        for (const match of text.matchAll(new RegExp(`\\b${name}\\s*\\.AddEndpointFilter\\(new RequireRoleFilter\\(\\[([^\\]]*)\\]\\)\\)`, 'g'))) group.roles = rolesIn(match[1]);
        // MIG-02: the group helper that also records the roles for the OpenAPI document
        for (const match of text.matchAll(new RegExp(`\\b${name}\\s*\\.RequireRoles\\(([^)]*)\\)`, 'g'))) group.roles = rolesIn(match[1]);
    }

    const routes = [];
    for (const match of text.matchAll(/\b(\w+)\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]*)"/g)) {
        const [, owner, verb, path] = match;
        const body = text.slice(match.index, statementEnd(text, match.index));
        const own = body.match(/\.RequireRole\(([^)]*)\)/);
        const group = groups.get(owner);
        routes.push({ key: `${owner} ${verb.toUpperCase()} ${path}`, owner, path, roles: group?.roles ?? (own ? rolesIn(own[1]) : null), body });
    }
    return routes;
};

// Routes anyone may call: the public read side, the two anonymous forms (each rate limited), the sign-in family, the featured-job list and the payment
// provider's callback (it carries no user; its signature is checked in BillingService).
const PUBLIC = new Set([
    // FEAT-18: the Google redirect and callback, and the second step of that sign-in (bound to an encrypted HttpOnly cookie)
    'auth GET /{provider}',
    'auth GET /{provider}/callback',
    'api GET /lookups/job-options',
    'api POST /auth/external-2fa',
    // NEW-231: public, tied to the encrypted cookie that the provider's callback set.
    'api POST /auth/external-signup',
    'api POST /auth/external-signup/confirm',
    'api GET /jobs',
    'api GET /jobs/search', // FEAT-07: the same public postings as /jobs
    'api POST /auth/verify-email', // FEAT-05: the signed token in the body is the credential
    'api GET /avatars/{key}',
    'api GET /logos/{key}',
    'api GET /jobs/{id:int}',
    'api GET /categories',
    'api GET /stats',
    'api POST /contact',
    // FEAT-15: the link in an alert mail; its keyed token is the permission
    'api POST /alerts/unsubscribe',
    'api POST /ratings',
    'api GET /ratings/featured',
    // NEW-148: the company directory shows what the public job list already shows
    'api GET /companies',
    'api GET /companies/{id:int}',
    'api GET /companies/{id:int}/jobs',
    'open GET /featured',
    'open POST /webhook',
]);
const PUBLIC_GROUPS = new Set(['auth']);

// The role each protected area must require: SeekerOnly = User, EmployerOnly = Employer, AdminOnly = Admin; the inbox is for the two sides of a conversation.
const EXPECTED = {
    employer: ['Employer'],
    admin: ['Admin'],
    group: ['Employer', 'User'],
    me: ['User'],
    mine: ['Employer'],
    searches: ['User'],
    lists: ['User'],
    followed: ['User'],
    push: ['User'],
    reports: ['User'],
    verification: ['Employer', 'User'],
    account: [],
    // SEC-20: the caller's own consent record.
    consent: ['Employer', 'User'],
    // FEAT-16: every signed-in role, always the caller's own notifications.
    notifications: ['Admin', 'Employer', 'User'],
    // FEAT-14: only seekers opt in.
    openToWork: ['User'],
};
// FEAT-06: `account` is every signed-in role, always on the caller's own record.
const EXPECTED_ROUTE = { 'api POST /jobs/{id:int}/applications': ['User'], 'api GET /me': [], 'me PUT /avatar': [] };

const SCOPED = /user\.GetId\(\)|\(\s*user\s*,\s*service\b/;

const findProblems = (text: string) => {
    const problems = [];
    for (const route of analyse(text)) {
        if (PUBLIC.has(route.key) || PUBLIC_GROUPS.has(route.owner)) continue;
        if (route.roles === null) {
            problems.push(`${route.key}: not behind a role check (add RequireRole / a RequireRoleFilter group, or list it as public on purpose)`);
            continue;
        }
        const expected = (EXPECTED_ROUTE as any)[route.key] ?? (EXPECTED as any)[route.owner];
        if (expected === undefined) problems.push(`${route.key}: no expected role is written down for this route`);
        else if (JSON.stringify(route.roles) !== JSON.stringify([...expected].sort())) problems.push(`${route.key}: requires [${route.roles}] but should require [${[...expected].sort()}]`);

        // Ownership: a handler of a protected area passes the signed-in user's id to the service; with a record id in the route it must pass both.
        const acts = ['employer', 'me', 'group', 'mine', 'account', 'consent', 'followed', 'notifications', 'openToWork'].includes(route.owner) || route.key === 'api POST /jobs/{id:int}/applications';
        if (acts && !SCOPED.test(route.body)) problems.push(`${route.key}: does not scope the query to the signed-in user`);
        const recordId = route.path.match(/\{(\w+):int\}/)?.[1];
        if (acts && recordId && !new RegExp(`user\\.GetId\\(\\)\\s*,\\s*${recordId}\\b|\\(\\s*user\\s*,\\s*service\\s*,\\s*${recordId}\\b`).test(route.body))
            problems.push(`${route.key}: the record id '${recordId}' is not passed together with the user's id`);
    }
    return problems;
};

describe('endpoint authorisation (API-02)', () => {
    const endpointFiles = [
        'V1Endpoints.cs',
        'MessageEndpoints.cs',
        'InterviewEndpoints.cs',
        'SavedListEndpoints.cs',
        'PushEndpoints.cs',
        'JobSearchEndpoints.cs',
        'EmailVerificationEndpoints.cs',
        'ConsentEndpoints.cs',
        'ModerationEndpoints.cs',
        'BillingEndpoints.cs',
        'SavedSearchEndpoints.cs',
        'SignInEndpoints.cs',
        'AccountEndpoints.cs',
        'CompanyEndpoints.cs',
        'NotificationEndpoints.cs',
        'ReminderEndpoints.cs',
        'SeekerSearchEndpoints.cs',
    ].map((name) => join(apiDir, 'Endpoints', name));
    const text = endpointFiles.map((file) => readFileSync(file, 'utf8')).join('\n');

    it('finds the routes it is meant to check', () => {
        const routes = analyse(text);
        expect(routes.length).toBeGreaterThan(55);
        for (const owner of ['employer', 'admin', 'me', 'group', 'auth', 'api'])
            expect(
                routes.some((route) => route.owner === owner),
                owner,
            ).toBe(true);
    });

    it('puts every route behind the right role, scoped to its owner', () => {
        expect(findProblems(text)).toEqual([]);
    });

    it('only the endpoint files, the client-error report and the OpenAPI document map routes', () => {
        const others = sources(apiDir)
            .filter((file: string) => !endpointFiles.includes(file))
            .filter((file: PathOrFileDescriptor) => /\.Map(Get|Post|Put|Patch|Delete|Methods|Group)\(/.test(readFileSync(file, 'utf8')))
            .map((file: string) => file.replace(`${apiDir}/`, ''))
            .sort();
        // MIG-02: OpenApiDocument.cs maps GET /openapi/v1.json, which is public on purpose and off unless OpenApi:Enabled (Development by default); it is not under /api/v1.
        // FEAT-34: SeoEndpoints.cs maps the crawler page and sitemaps: public on purpose, read-only, outside /api/v1.
        expect(others).toEqual(['Endpoints/SeoEndpoints.cs', 'ErrorTracking/ErrorTrackingSetup.cs', 'Infrastructure/OpenApiDocument.cs']);
        expect(readFileSync(`${apiDir}/Endpoints/SeoEndpoints.cs`, 'utf8')).not.toMatch(/\.Map(Post|Put|Patch|Delete|Methods)\(/);
    });

    it('the whole employer, admin and inbox areas are protected as groups', () => {
        const byOwner = (owner: string) => analyse(text).filter((route) => route.owner === owner);
        expect(byOwner('employer').length).toBeGreaterThanOrEqual(14);
        expect(byOwner('admin').length).toBeGreaterThanOrEqual(15);
        expect(byOwner('group').length).toBeGreaterThanOrEqual(4);
        for (const route of [...byOwner('employer'), ...byOwner('admin'), ...byOwner('group')]) expect(route.roles, route.key).not.toBeNull();
    });

    describe('the check itself', () => {
        const wrap = (body: string) => `var api = app.MapGroup("/api/v1");\n${body}`;

        it('flags a route with no role check', () => {
            expect(findProblems(wrap('api.MapGet("/secret", () => 1);'))).toEqual([
                'api GET /secret: not behind a role check (add RequireRole / a RequireRoleFilter group, or list it as public on purpose)',
            ]);
        });

        it('flags a seeker route that asks for the wrong role', () => {
            const code = wrap('api.MapPost("/jobs/{id:int}/applications", async (int id, ClaimsPrincipal user, S s) => { await s.A(user.GetId(), id); return 1; }).RequireRole(UserRole.Employer);');
            expect(findProblems(code).join()).toContain('requires [Employer] but should require [User]');
        });

        it('flags an employer route that does not scope to the user, or drops the record id', () => {
            const group = (handler: string) =>
                wrap(
                    `var employer = api.MapGroup("/employer");\nemployer.RequireAuthorization();\nemployer.AddEndpointFilter(new RequireRoleFilter([UserRole.Employer]));\nemployer.MapGet("/jobs/{id:int}", ${handler});`,
                );
            expect(findProblems(group('async (int id, EmployerService s) => await s.All()')).join()).toContain('does not scope the query to the signed-in user');
            expect(findProblems(group('async (int id, ClaimsPrincipal user, EmployerService s) => await s.Mine(user.GetId())')).join()).toContain("record id 'id' is not passed");
            expect(findProblems(group('async (int id, ClaimsPrincipal user, EmployerService s) => await s.Get(user.GetId(), id)'))).toEqual([]);
        });

        it('reads a group declared with RequireRoles (MIG-02) as role-guarded', () => {
            const code = wrap('var admin = api.MapGroup("/admin");\nadmin.RequireRoles(UserRole.Admin, UserRole.Employer);\nadmin.MapGet("/stats", async (AdminService s) => 1);');
            expect(findProblems(code).join()).toContain('requires [Admin,Employer] but should require [Admin]');
        });

        it('flags an admin group that lets another role in', () => {
            const code = wrap(
                'var admin = api.MapGroup("/admin");\nadmin.RequireAuthorization();\nadmin.AddEndpointFilter(new RequireRoleFilter([UserRole.Admin, UserRole.Employer]));\nadmin.MapGet("/stats", async (AdminService s) => 1);',
            );
            expect(findProblems(code).join()).toContain('requires [Admin,Employer] but should require [Admin]');
        });

        it('reads a route whose strings and comments hold brackets and semicolons as one statement', () => {
            const code = wrap('api.MapGet("/x", () => { // a; (b\n return Results.Text("a; (b"); }).RequireRole(UserRole.User);');
            expect(analyse(code)[0]?.roles).toEqual(['User']);
        });
    });
});
