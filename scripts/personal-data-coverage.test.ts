// SEC-20: deleting an account keeps the user row, so no database cascade runs. Every table that points at a person must therefore be named in
// EraseAsync and ExportAsync, or listed below with the reason it is not.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(`backend/src/JobHot.Infrastructure/Persistence/${path}`, 'utf8').replace(/\r/g, '');

const KEPT_ON_ERASE: Record<string, string> = {
    Orders: 'invoices are kept (accounting)',
    ApplicationEvents: 'a status and a time, no words of the person',
};
const NOT_EXPORTED: Record<string, string> = {
    Totp: 'a secret; the export says only whether two-step sign-in is on',
    RecoveryCodes: 'hashes of secrets',
    EmailChanges: 'short-lived code hashes',
    PasswordResets: 'short-lived code hashes', // pragma: allowlist secret
    AuditLog: 'records of administrators',
};

const context = read('JobHotDbContext.cs');
const entities = read('Entities.cs');
const personal = [...context.matchAll(/DbSet<(\w+)>\s+(\w+)/g)]
    .filter(([, entity]) => new RegExp(`class ${entity}\\b[^{]*\\{[^}]*?(?:\\{ get; set; \\}[^}]*?)*?\\b(UserId|OwnerUserId|SeekerId|SenderId|EmployerId) \\{`).test(entities))
    .map(([, , set]) => set!);

const repository = read('EfAccountRepository.cs');
const between = (start: string, end?: string) => repository.slice(repository.indexOf(start), end ? repository.indexOf(end) : undefined);
const exported = between('ExportAsync(', 'EraseAsync(');
const erased = between('EraseAsync(');

describe('account deletion and data export cover every personal table', () => {
    it('finds the tables to check', () => {
        expect(personal).toEqual(expect.arrayContaining(['SeekersOpen', 'Notifications', 'Sessions', 'ExternalLogins']));
    });

    it('erases each of them', () => {
        expect(personal.filter((set) => !(set in KEPT_ON_ERASE) && !erased.includes(`db.${set}.`))).toEqual([]);
    });

    it('exports each of them', () => {
        expect(personal.filter((set) => !(set in NOT_EXPORTED) && !exported.includes(`db.${set}.`))).toEqual([]);
    });
});
