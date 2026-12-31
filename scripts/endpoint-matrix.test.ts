import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// MIG-06: EndpointMatrixTests.cs (the .NET suite) walks docs/api/v1.openapi.json. This guard keeps the two ends of that contract honest without a .NET SDK: the document
// names its roles with the same three words the matrix knows, and every route is either public or carries a role list or is "any signed-in role" on purpose.
const root = process.cwd();
const spec = JSON.parse(readFileSync(join(root, 'docs/api/v1.openapi.json'), 'utf8'));
const matrix = readFileSync(join(root, 'backend/tests/JobHot.Api.IntegrationTests/EndpointMatrixTests.cs'), 'utf8');
const operations = Object.entries(spec.paths).flatMap(([path, methods]) => Object.entries(methods as Record<string, any>).map(([method, op]) => ({ path, method, op })));

describe('the endpoint matrix reads the OpenAPI document (MIG-06)', () => {
    it('finds the operations the matrix expects', () => {
        expect(operations.length).toBeGreaterThanOrEqual(58);
        expect(matrix).toContain('docs", "api", "v1.openapi.json"');
        expect(matrix).toMatch(/operations\.Count >= 58/);
    });

    it('uses only role names the matrix has tokens for', () => {
        const known = new Set(['admin', 'user', 'employer']);
        const used = new Set(operations.flatMap(({ op }) => (op as any)['x-roles'] ?? []));
        for (const role of used) expect(known.has(role), role).toBe(true);
        expect(matrix).toContain('["admin", "user", "employer"]');
    });

    it('every secured route names its roles or is open to any signed-in role, and the other routes carry no roles', () => {
        for (const { path, method, op } of operations) {
            const secured = Array.isArray((op as any).security) && (op as any).security.length > 0;
            if (!secured) expect((op as any)['x-roles'], `${method} ${path}`).toBeUndefined();
        }
        const anyRole = operations.filter(({ op }) => (op as any).security?.length && ((op as any)['x-roles'] ?? []).length === 3);
        expect(anyRole.map(({ path }) => path).sort()).toEqual([
            '/api/v1/auth/refresh',
            '/api/v1/me',
            '/api/v1/me/account/2fa/',
            '/api/v1/me/account/2fa/disable',
            '/api/v1/me/account/2fa/enable',
            '/api/v1/me/account/2fa/setup',
            '/api/v1/me/account/delete',
            '/api/v1/me/account/email',
            '/api/v1/me/account/email/confirm',
            '/api/v1/me/account/export',
            '/api/v1/me/account/external/',
            '/api/v1/me/account/external/{provider}',
            '/api/v1/me/account/language',
            '/api/v1/me/account/password',
            '/api/v1/me/account/sessions',
            '/api/v1/me/account/sessions',
            '/api/v1/me/account/sessions/{id}',
            '/api/v1/me/avatar',
            '/api/v1/me/notifications/',
            '/api/v1/me/notifications/read',
            '/api/v1/me/reminders/',
            '/api/v1/me/reminders/',
        ]);
    });

    it('the matrix checks each of the five things it promises', () => {
        for (const name of [
            'Every_secured_route_refuses_a_missing_token_and_a_role_it_does_not_allow',
            'Public_routes_need_no_token_and_never_fail_on_the_server',
            'A_route_with_required_fields_rejects_an_empty_body_with_a_validation_problem',
            'A_record_that_does_not_exist_is_never_a_server_error_or_a_leak',
            'Every_read_route_without_parameters_answers_200_with_json_for_each_allowed_role',
        ])
            expect(matrix, name).toContain(name);
    });
});
