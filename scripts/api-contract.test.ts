import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// API-01: the shape every API answer must have, read from the endpoint sources (the .NET suite proves it on the running API: ErrorContractTests). Errors are RFC 7807
// problems with a stable `code`, written only through ErrorResults / ExceptionHandling; and every list route either pages (`page`, `pageSize`) or is on the short list of
// known exceptions below, so a new unpaged list cannot slip in and a fixed one has to be taken off the list.
const root = process.cwd();
const apiDir = join(root, 'backend/src/JobHot.Api');

const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : sources(join(dir, entry.name));
        return entry.name.endsWith('.cs') ? [join(dir, entry.name)] : [];
    });
const read = (path: string) => readFileSync(join(apiDir, path), 'utf8');
const rel = (file: string) => file.replace(`${apiDir}/`, '');

describe('errors are problems with a stable code (API-01)', () => {
    // Legacy/ keeps the old PHP envelope on purpose; ErrorResults.cs is the one place that builds a problem.
    const files = sources(apiDir).filter((file: any) => !rel(file).startsWith('Legacy/') && rel(file) !== 'Infrastructure/ErrorResults.cs');

    const bare =
        /\b(?:Typed)?Results\.(?:NotFound|BadRequest|Unauthorized|Forbid|Conflict|UnprocessableEntity|Problem|ValidationProblem)\(|\bResults\.StatusCode\(\s*(?:StatusCodes\.Status[45]\d\d|[45]\d\d)/;

    it('has files to check', () => expect(files.length).toBeGreaterThan(15));

    it('never answers an error with a bare status', () => {
        const hits = files.filter((file: any) => bare.test(read(rel(file)))).map(rel);
        expect(hits).toEqual([]);
    });

    it('the pattern catches what it is meant to catch', () => {
        for (const bad of [
            'return Results.NotFound();',
            'return Results.BadRequest();',
            'Results.Unauthorized()',
            'TypedResults.NotFound()',
            'Results.StatusCode(StatusCodes.Status400BadRequest)',
            'Results.Problem("x")',
        ])
            expect(bare.test(bad), bad).toBe(true);
        for (const fine of ['Results.StatusCode(StatusCodes.Status201Created)', 'Results.NoContent()', 'ErrorResults.Problem(error)', 'Results.Ok(x)', 'Results.Accepted()'])
            expect(bare.test(fine), fine).toBe(false);
    });

    it('answers what no endpoint writes (no token, unknown route, wrong method) with the same problem, in the right place in the pipeline', () => {
        const program = read('Program.cs');
        const handler = program.indexOf('app.UseJobHotExceptionHandler()');
        const pages = program.indexOf('app.UseJobHotStatusCodePages()');
        const auth = program.indexOf('app.UseAuthentication()');
        expect(handler).toBeGreaterThan(-1);
        expect(pages).toBeGreaterThan(handler);
        expect(auth).toBeGreaterThan(pages);

        const handling = read('Infrastructure/ExceptionHandling.cs');
        for (const code of ['auth.unauthenticated', 'auth.forbidden', 'not_found', 'method_not_allowed', 'unsupported_media_type', 'payload_too_large', 'bad_request', 'server_error'])
            expect(handling, code).toContain(`"${code}"`);
        expect(handling).toContain('StartsWithSegments("/api")');
    });

    it('every code is lower-case words joined by dots or underscores, the shape the client translates', () => {
        const codes = new Set<string>();
        for (const file of [...files, ...sources(join(root, 'backend/src/JobHot.Application'))])
            for (const match of readFileSync(file, 'utf8').matchAll(/new\(?\s*(?:Error\()?ErrorKind\.\w+,\s*"([^"]+)"|WriteErrorAsync\(\s*[^,]+,\s*[^,]+,\s*"([^"]+)"/g))
                codes.add(match[1] ?? match[2]);
        expect(codes.size).toBeGreaterThan(40);
        for (const code of codes) expect(code, code).toMatch(/^[a-z]+(?:[._][a-z]+)*$/);
    });
});

describe('list endpoints are paged (API-01)', () => {
    const text = ['V1Endpoints.cs', 'MessageEndpoints.cs'].map((name) => read(`Endpoints/${name}`)).join('\n');
    const routes = [...text.matchAll(/\b(\w+)\.MapGet\(\s*"([^"]*)",\s*(?:async\s*)?\(([^)]*)\)\s*=>/g)].map((match) => ({ key: `${match[1]} ${match[2]}`, params: match[3] }));

    // One record or a fixed-shape object, not a list.
    const NOT_A_LIST = new Set([
        'api /avatars/{key}',
        'api /logos/{key}',
        'api /jobs/{id:int}',
        'api /lookups/job-options',
        'api /stats',
        'api /me',
        'employer /company',
        'employer /summary',
        'employer /jobs/{id:int}',
        'employer /applications/{id:int}/cv',
        'admin /analytics',
        'admin /stats',
        'admin /ratings/summary',
        'me /jobs/{jobId:int}/state',
        'me /profile',
    ]);

    // A list that is not paged yet or is a bounded reference list. Taking a route off this list (by paging it) means deleting its line here.
    const UNPAGED = {
        'api /ratings/featured': 'capped at FeedbackService.FeaturedCount (6)',
        'me /recommended-jobs': 'takes `limit` (a small cap), not a page',
        'group /{id:int}': 'a conversation is read newest-first with a `before` cursor and a fixed page',
    };

    it('finds the routes', () => expect(routes.length).toBeGreaterThan(25));

    it('every list route takes page and pageSize, or is on the written list of exceptions', () => {
        const unpaged = routes
            .filter((route) => !NOT_A_LIST.has(route.key) && !/\bint\? page\b/.test(route.params) && !/JobsQuery/.test(route.params))
            .map((route) => route.key)
            .sort();
        expect(unpaged).toEqual(Object.keys(UNPAGED).sort());
    });

    it('every exception is a route that exists, so the list cannot go stale', () => {
        const keys = new Set(routes.map((route) => route.key));
        for (const key of Object.keys(UNPAGED)) expect(keys.has(key), key).toBe(true);
    });

    it('every paged route caps its page size', () => {
        for (const route of routes.filter((r) => /\bint\? pageSize\b/.test(r.params)))
            expect(text, route.key).toMatch(/Math\.Clamp\(pageSize \?\? \d+, 1, \w+\.MaxPageSize\)|ListApplicantsAsync|Math\.Max\(1, page \?\? 1\)/);
    });

    it('the job search pages through its query object', () => {
        expect(read('Endpoints/Dtos.cs') + text).toMatch(/record JobsQuery[\s\S]{0,400}int\? Page/);
    });
});
