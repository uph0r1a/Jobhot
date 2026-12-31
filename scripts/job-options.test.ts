import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** BUG-29: the forms keep a copy of the server's lists for when the lookup fails; it must be the same list. */
const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');
const list = (source: string, pattern: RegExp) => [...(source.match(pattern)?.[1] ?? '').matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
const server = (name: string) => list(read('backend/src/JobHot.Application/Jobs/JobOptions.cs'), new RegExp(`${name} = \\[([^\\]]*)\\]`));
const web = (path: string, name: string) => list(read(path), new RegExp(`const ${name}\\b[^=]*= \\[([^\\]]*)\\]`));

describe('job option lists (BUG-29)', () => {
    it.each([
        ['WorkTypes', 'src/types/api.ts', 'WORK_TYPES'],
        ['Levels', 'src/types/api.ts', 'LEVELS'],
        ['Locations', 'src/components/employer/constants.tsx', 'LOCATIONS'],
        ['Experiences', 'src/components/employer/constants.tsx', 'EXPERIENCES'],
    ])('the built-in %s equal the server’s', (serverName, path, webName) => {
        expect(server(serverName).length).toBeGreaterThan(0);
        expect(web(path, webName)).toEqual(server(serverName));
    });
});
