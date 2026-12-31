// GO-06: a production database is built from the schema only. backend/db/seed/jobhot.sql also holds demo data (14 users that share one known
// password hash, including admin@jobhot.vn, plus sample jobs, applications, ratings and talent rows); none of that may exist in production.
//
//   node scripts/production-schema.ts                  the schema (CREATE/SET/USE and the reference categories) on stdout, no demo rows
//   node scripts/production-schema.ts test-user-query  the SELECT that finds any seeded account in a database (used by check-no-test-users.sh)
//
// Load it, then the forward-only patches, then create the first administrator (docs/first-admin.md):
//   node scripts/production-schema.ts | mariadb -u<admin user> -p ; for p in backend/db/*.sql; do mariadb -u<admin user> -p jobhot < "$p"; done
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Tables whose rows are reference data the application needs on day one (the admin can edit them in the Categories tab). */
export const KEEP_DATA_FOR = new Set(['categories']);

/** Splits an SQL script into statements without being fooled by `;` inside strings, backticks or comments. Comments are dropped. */
export const splitStatements = (sql: any) => {
    const statements: string[] = [];
    let current = '';
    let i = 0;
    const flush = () => {
        const text = current.trim();
        if (text) statements.push(text);
        current = '';
    };
    while (i < sql.length) {
        const ch = sql[i];
        const next = sql[i + 1];
        if (ch === '-' && next === '-' && (sql[i + 2] === ' ' || sql[i + 2] === '\t' || sql[i + 2] === '\n' || sql[i + 2] === '\r' || i + 2 >= sql.length)) {
            while (i < sql.length && sql[i] !== '\n') i++;
        } else if (ch === '#') {
            while (i < sql.length && sql[i] !== '\n') i++;
        } else if (ch === '/' && next === '*') {
            const end = sql.indexOf('*/', i + 2);
            i = end === -1 ? sql.length : end + 2;
        } else if (ch === "'" || ch === '"' || ch === '`') {
            let j = i + 1;
            while (j < sql.length) {
                if (sql[j] === '\\' && ch !== '`') j += 2;
                else if (sql[j] === ch && sql[j + 1] === ch) j += 2;
                else if (sql[j] === ch) break;
                else j++;
            }
            current += sql.slice(i, j + 1);
            i = j + 1;
        } else if (ch === ';') {
            flush();
            i++;
        } else {
            current += ch;
            i++;
        }
    }
    flush();
    return statements;
};

// NEW-100: the seed wraps its INSERTs in a guard block. These whole lines are the wrapper, not statements of the schema.
const SEED_GUARD = /^(?:DELIMITER .*|BEGIN NOT ATOMIC|IF NOT EXISTS .* THEN|START TRANSACTION;|COMMIT;|ELSE|SELECT 'jobhot\.sql:.*;|END IF;|END \$\$)\r?$/gm;
const statementsOf = (sql: any) => splitStatements(String(sql).replace(SEED_GUARD, ''));

const insertTarget = (statement: any) => /^INSERT\s+(?:IGNORE\s+)?INTO\s+`?(\w+)`?/i.exec(statement)?.[1]?.toLowerCase() ?? null;

/** The schema without demo rows: every statement except INSERTs into tables that are not reference data. */
export const productionSchema = (sql: any) =>
    statementsOf(sql)
        .filter((statement) => {
            const table = insertTarget(statement);
            return table === null || KEEP_DATA_FOR.has(table);
        })
        .map((statement) => `${statement};`)
        .join('\n\n') + '\n';

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/;
const BCRYPT = /^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/;

/** The e-mails and password hashes of the seed's users: what must not exist in production. */
export const seededAccounts = (sql: any) => {
    const insert = statementsOf(sql).find((statement) => insertTarget(statement) === 'users');
    if (!insert) return { emails: [], hashes: [] };
    const literals = [...insert.matchAll(/'((?:[^'\\]|\\.|'')*)'/g)].map((match) => match[1]);
    return {
        emails: [...new Set(literals.filter((value) => EMAIL.test(value)).map((value) => value.toLowerCase()))],
        hashes: [...new Set(literals.filter((value) => BCRYPT.test(value)))],
    };
};

/** One SELECT that returns a row for every account that came from the seed, found by e-mail or by the shared demo password hash. */
export const testUserQuery = (sql: any) => {
    const { emails, hashes } = seededAccounts(sql);
    if (emails.length === 0 && hashes.length === 0) throw new Error('no seeded users found in the SQL; refusing to build a check that would pass for the wrong reason');
    const quote = (values: any) => values.map((value: any) => `'${value}'`).join(', ');
    const conditions = [];
    if (emails.length > 0) conditions.push(`LOWER(email) IN (${quote(emails)})`);
    if (hashes.length > 0) conditions.push(`password IN (${quote(hashes)})`);
    return `SELECT id, email, role FROM users WHERE ${conditions.join(' OR ')} ORDER BY id`;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const sql = readFileSync(resolve(process.cwd(), 'backend/db/seed/jobhot.sql'), 'utf8');
    const command = process.argv[2] ?? 'schema';
    if (command === 'schema') process.stdout.write(productionSchema(sql));
    else if (command === 'test-user-query') process.stdout.write(`${testUserQuery(sql)}\n`);
    else {
        console.error('usage: node scripts/production-schema.ts [schema|test-user-query]');
        process.exit(2);
    }
}
