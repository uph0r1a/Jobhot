// MIG-02: static guard for the OpenAPI description of /api/v1 (the live check is backend/tests/e2e/openapi_check.py).
import { PathOrFileDescriptor } from 'fs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');
const doc = JSON.parse(read('docs/api/v1.openapi.json'));
const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        if (n === 'bin' || n === 'obj') return [];
        return statSync(p).isDirectory() ? files(p) : p.endsWith('.cs') ? [p] : [];
    });
const operations = Object.entries(doc.paths).flatMap(([path, item]) => Object.entries(item as Record<string, any>).map(([method, op]) => ({ path, method, op })));

describe('docs/api/v1.openapi.json (MIG-02)', () => {
    it('is OpenAPI 3.0.3 with both security schemes', () => {
        expect(doc.openapi).toBe('3.0.3');
        expect(Object.keys(doc.components.securitySchemes).sort()).toEqual(['bearer', 'sessionCookie']);
    });

    it('has unique operation ids and resolvable references', () => {
        const ids = operations.map((o) => (o.op as any).operationId);
        expect(new Set(ids).size).toBe(ids.length);
        const refs = [...JSON.stringify(doc).matchAll(/"\$ref":\s*"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
        expect(refs.length).toBeGreaterThan(0);
        expect(refs.filter((r) => !doc.components.schemas[r])).toEqual([]);
    });

    it('names the roles of every secured operation', () => {
        const secured = operations.filter((o) => (o.op as any).security?.length);
        expect(secured.length).toBeGreaterThan(30);
        expect(secured.filter((o) => !(o.op as any)['x-roles']?.length).map((o) => `${o.method} ${o.path}`)).toEqual([]);
    });

    it('gives every 2xx that returns a body a schema (API-07)', () => {
        const noBody = ['post /api/v1/ratings 201', 'post /api/v1/jobs/{id}/applications 201', 'post /api/v1/contact 202', 'post /api/v1/auth/password-reset 202'];
        const wrong = operations.flatMap(({ path, method, op }) => {
            const success = Object.entries((op as any).responses).filter(([code]) => code.startsWith('2'));
            if (!success.length) return [`${method} ${path} has no success response`];
            return success.flatMap(([code, response]) => {
                const content = Object.values((response as any).content ?? {});
                const empty = code === '204' || noBody.includes(`${method} ${path} ${code}`);
                const ok = empty ? content.length === 0 : content.length > 0 && content.every((type: any) => Object.keys(type.schema ?? {}).length > 0);
                return ok ? [] : [`${method} ${path} ${code}`];
            });
        });
        expect(wrong).toEqual([]);
    });

    it('describes only /api/v1', () => {
        expect(Object.keys(doc.paths).filter((p) => !p.startsWith('/api/v1/'))).toEqual([]);
    });
});

describe('the API feeds the document (MIG-02)', () => {
    const api = files('backend/src/JobHot.Api');

    it('declares role groups through RequireRoles so the roles reach the document', () => {
        const offenders = api.filter((f: string) => !f.endsWith('CurrentUser.cs') && /AddEndpointFilter\(\s*new RequireRoleFilter\(/.test(read(f)));
        expect(offenders).toEqual([]);
    });

    it('serves the document only through OpenApi:Enabled, in both Program.cs files', () => {
        expect(read('backend/src/JobHot.Api/Program.cs')).toContain('MapJobHotOpenApi(');
        expect(read('backend/tests/JobHot.Api.Harness/Program.cs')).toContain('MapJobHotOpenApi(');
        expect(read('backend/src/JobHot.Api/Infrastructure/OpenApiDocument.cs')).toContain('"OpenApi:Enabled"');
    });

    it('is documented and checked by the e2e run', () => {
        expect(read('docs/api/README.md')).toContain('v1.openapi.json');
        expect(read('backend/tests/run-e2e.sh')).toContain('openapi_check.py');
        expect(read('docs/configuration.md')).toContain('OpenApi__Enabled');
    });
});
