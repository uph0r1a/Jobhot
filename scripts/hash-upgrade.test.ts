// NEW-09 (static part): login rewrites a weaker password hash after it verified. The C# behaviour is covered by xUnit and the e2e script (run where .NET exists);
// this reads the sources and fails when the wiring is cut: the port, every implementer, the order inside LoginAsync, the compare-and-set, and "no session ends".
import { PathOrFileDescriptor } from 'fs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: PathOrFileDescriptor) => readFileSync(f, 'utf8');
const cs: string[] = [];
const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (/[\\/](bin|obj)$/.test(p)) continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.cs')) cs.push(p);
    }
};
walk('backend');

const ports = read('backend/src/JobHot.Application/Abstractions/Ports.cs');
const auth = read('backend/src/JobHot.Application/Auth/AuthService.cs');
const ef = read('backend/src/JobHot.Infrastructure/Persistence/EfUserRepository.cs');
const bcrypt = read('backend/src/JobHot.Infrastructure/Security/BCryptPasswordService.cs');

describe('hash upgrade on login', () => {
    it('the ports declare NeedsRehash and a compare-and-set UpgradePasswordHashAsync', () => {
        expect(ports).toMatch(/bool NeedsRehash\(string hash\);/);
        expect(ports).toMatch(/Task<bool> UpgradePasswordHashAsync\(int id, string currentHash, string newHash, CancellationToken ct\);/);
    });

    it('every implementer of the two ports has the new member (production, harness and unit-test fakes)', () => {
        const implementing = (iface: string) => cs.filter((f) => new RegExp(`class \\w+[^{]*:\\s*[^{]*\\b${iface}\\b`).test(read(f)) && !f.endsWith('Ports.cs'));
        const passwords = implementing('IPasswordService');
        const users = implementing('IUserRepository');
        expect(passwords.length).toBeGreaterThanOrEqual(3);
        expect(users.length).toBeGreaterThanOrEqual(3);
        for (const f of passwords) expect(read(f), f).toMatch(/bool NeedsRehash\(/);
        for (const f of users) expect(read(f), f).toMatch(/Task<bool> UpgradePasswordHashAsync\(/);
    });

    it('LoginAsync upgrades only after the password and the suspension check passed, before it returns the user', () => {
        const login = auth.slice(auth.indexOf('public async Task<Result<AuthenticatedUser>> LoginAsync'), auth.indexOf('public async Task<Result<UserRole>> RegisterAsync'));
        const suspended = login.indexOf('auth.suspended');
        const upgrade = login.indexOf('await UpgradeHashIfOldAsync(user, password, ct);');
        const success = login.lastIndexOf('Result<AuthenticatedUser>.Success');
        expect(suspended).toBeGreaterThan(0);
        expect(upgrade).toBeGreaterThan(suspended);
        expect(success).toBeGreaterThan(upgrade);
    });

    it('a failed rewrite cannot fail the login, but cancellation still propagates', () => {
        const body = auth.slice(auth.indexOf('private async Task UpgradeHashIfOldAsync'), auth.indexOf('public async Task<Result<UserRole>> RegisterAsync'));
        expect(body).toMatch(/catch \(Exception ex\) when \(ex is not OperationCanceledException\)/);
        expect(body).toMatch(/passwords\.NeedsRehash\(user\.PasswordHash\)/);
    });

    it('the database write only replaces the hash it verified and never ends a session', () => {
        const body = ef.slice(ef.indexOf('UpgradePasswordHashAsync'), ef.indexOf('private static readonly Expression'));
        expect(body).toMatch(/u\.Id == id && u\.PasswordHash == currentHash/);
        expect(body).toMatch(/SetProperty\(u => u\.PasswordHash, newHash\)/);
        expect(body).not.toMatch(/PasswordChangedAt/);
    });

    it('bcrypt: Hash writes the current work factor and NeedsRehash compares against the same constant', () => {
        expect(bcrypt).toMatch(/public const int WorkFactor = (\d+);/);
        expect(Number(bcrypt.match(/WorkFactor = (\d+);/)![1])).toBeGreaterThanOrEqual(12);
        expect(bcrypt).toMatch(/HashPassword\(password, WorkFactor\)/);
        expect(bcrypt).toMatch(/< WorkFactor/);
    });

    it('both layers have tests that exercise it', () => {
        expect(read('backend/tests/JobHot.Application.Tests/AuthServiceHashUpgradeTests.cs')).toMatch(/A_failing_database_write_does_not_fail_the_login/);
        expect(read('backend/tests/JobHot.Api.Tests/BCryptPasswordServiceTests.cs')).toMatch(/A_lower_cost_hash_needs_a_rewrite/);
        expect(read('backend/tests/e2e/e2e.py')).toMatch(/hash upgrade: logging in again/);
    });
});
