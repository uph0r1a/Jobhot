import { PathOrFileDescriptor } from 'fs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// DEP-05: `.env.example` is the one place that lists every variable, so it must not drift from the code. The settings are read from the backend
// sources (settings classes that declare `Section`, direct `configuration["A:B"]` reads, the connection string) and from appsettings.json.

const root = process.cwd(); // like the other script tests: `npm test` runs from the repository root
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const example = read('.env.example');

function csFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : csFiles(join(dir, entry.name));
        return entry.name.endsWith('.cs') ? [join(dir, entry.name)] : [];
    });
}

const toEnv = (key: string) => key.replaceAll(':', '__');

/** Settings classes: `public const string Section = "X";` and the `{ get; init; }` properties of the same class (arrays take an `__0`). */
function sectionSettings(source: string) {
    const names = [];
    for (const match of source.matchAll(/public const string Section = "([^"]+)";/g)) {
        const open = source.indexOf('{', source.lastIndexOf('class ', match.index));
        let depth = 0;
        let end = open;
        for (; end < source.length; end++) {
            if (source[end] === '{') depth++;
            else if (source[end] === '}' && --depth === 0) break;
        }
        const body = source.slice(open, end);
        for (const prop of body.matchAll(/public\s+([\w<>?,.]+(?:\[\])?)\s+(\w+)\s*\{\s*get;\s*(?:init|set);\s*\}/g)) {
            const array = prop[1].endsWith('[]');
            names.push(`${toEnv(match[1])}__${prop[2]}${array ? '__0' : ''}`);
        }
    }
    return names;
}

function flatten(object: object, prefix = ''): string[] {
    return Object.entries(object).flatMap(([key, value]) => {
        const name = prefix ? `${prefix}__${key}` : key;
        if (Array.isArray(value)) return [`${name}__0`];
        return value !== null && typeof value === 'object' ? flatten(value, name) : [name];
    });
}

const sources = csFiles(join(root, 'backend', 'src')).map((file: PathOrFileDescriptor) => readFileSync(file, 'utf8'));
const fromClasses = sources.flatMap(sectionSettings);
const fromReads = sources.flatMap((source: string) => [...source.matchAll(/configuration\["([A-Za-z0-9]+(?::[A-Za-z0-9]+)+)"\]/g)].map((m) => toEnv(m[1])));
const fromAppSettings = flatten(JSON.parse(read('backend/src/JobHot.Api/appsettings.json'))).filter((name: string) => !name.startsWith('Logging__'));
const connection = sources.some((source: string | string[]) => source.includes('GetConnectionString(')) ? ['ConnectionStrings__JobHot'] : [];

// Not in a settings class or a direct read, but part of the contract with the host or the logging stack.
const hostVariables = ['ASPNETCORE_ENVIRONMENT', 'ASPNETCORE_URLS', 'AllowedHosts', 'Logging__LogLevel__Default'];

const known = [...new Set([...fromClasses, ...fromReads, ...fromAppSettings, ...connection])].sort();
const tokenIn = (text: string, name: any) => new RegExp(`(^|[^A-Za-z0-9_])${name}($|[^A-Za-z0-9_])`, 'm').test(text);

describe('.env.example (DEP-05)', () => {
    it('finds the settings it is supposed to check (guards the scanner itself)', () => {
        for (const name of [
            'ConnectionStrings__JobHot',
            'Security__HashKey',
            'DataProtection__KeysPath',
            'Email__Smtp__Host',
            'Email__Smtp__SiteUrl',
            'Cors__AllowedOrigins__0',
            'ForwardedHeaders__OriginSecret',
            'RateLimiting__AuthPermitsPerMinute',
            'Auth__AccessTokenMinutes',
        ])
            expect(known, name).toContain(name);
    });

    it('lists every setting the backend reads', () => {
        const missing = [...known, ...hostVariables].filter((name) => !tokenIn(example, name));
        expect(missing).toEqual([]);
    });

    it('names no backend setting that the code does not have', () => {
        const knownNames = new Set([...known, ...hostVariables]);
        const stale = [...example.matchAll(/(?<![A-Za-z0-9_])([A-Za-z]+(?:__[A-Za-z0-9]+)+?)(_FILE)?(?![A-Za-z0-9_])/g)]
            .map((m) => m[1])
            .map((name) => name.replace(/__\d+$/, '__0'))
            .filter((name) => !knownNames.has(name) && name !== 'Section__Key');
        expect([...new Set(stale)]).toEqual([]);
    });

    it('has no active assignment: copying the file must never switch a value on', () => {
        const active = example.split('\n').filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'));
        expect(active).toEqual([]);
    });

    it.each(['ConnectionStrings__JobHot', 'Security__HashKey', 'Email__Smtp__Password', 'ForwardedHeaders__OriginSecret', 'MARIADB_ROOT_PASSWORD', 'MARIADB_PASSWORD', 'ORIGIN_SECRET'])(
        'shows %s with an obvious placeholder, never a believable secret',
        (name) => {
            const line = example.split('\n').find((l) => new RegExp(`^#\\s*${name}=`).test(l));
            expect(line, `${name} has an example line`).toBeDefined();
            expect(line).toMatch(/<[^<>]+>/);
        },
    );

    it('mentions the file-based secrets and the config document', () => {
        expect(example).toContain('_FILE');
        expect(example).toContain('docs/configuration.md');
    });
});
