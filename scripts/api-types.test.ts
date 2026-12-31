import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generate, SOURCE, TARGET, type OpenApi } from './gen-api-types';

const read = (path: string): string => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
const document = (): OpenApi => JSON.parse(read(SOURCE)) as OpenApi;

describe('generated API types (TS-06)', () => {
    it('are up to date with the OpenAPI document (`npm run api:types`)', () => {
        expect(read(TARGET)).toBe(generate(document()));
    });

    it('refuses a shape it does not know instead of guessing a type', () => {
        const changed = document();
        changed.components.schemas['StatsDto']!.properties!['jobs'] = { type: 'object' };

        expect(() => generate(changed)).toThrow('unsupported schema');
    });

    it('refuses a page envelope that no longer matches `paged()`', () => {
        const changed = document();
        changed.components.schemas['PagedDtoOfJobDto']!.properties!['cursor'] = { type: 'string' };

        expect(() => generate(changed)).toThrow('not the page envelope');
    });
});
