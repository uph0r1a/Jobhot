// TS-06: writes `src/lib/api.generated.ts` from `docs/api/v1.openapi.json`, which the .NET API describes itself and `run-e2e.sh` checks against the code.
//   npm run api:types              rewrite the file
//   npm run api:types -- --check   fail when the committed file differs
// Its own generator, not openapi-typescript or Orval: responses need runtime schemas in `zod/mini` (TS-08), which types alone or full zod would not give.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SOURCE = 'docs/api/v1.openapi.json';
export const TARGET = 'src/lib/api.generated.ts';

interface Schema {
    $ref?: string;
    allOf?: Schema[];
    type?: string;
    format?: string;
    nullable?: boolean;
    enum?: string[];
    items?: Schema;
    properties?: Record<string, Schema>;
    required?: string[];
}

interface Operation {
    requestBody?: { content: Record<string, { schema?: Schema }> };
    responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}

export interface OpenApi {
    paths: Record<string, Record<string, Operation>>;
    components: { schemas: Record<string, Schema> };
}

const camel = (name: string): string => name.charAt(0).toLowerCase() + name.slice(1);
const refName = (schema: Schema): string | undefined => (schema.$ref ?? schema.allOf?.[0]?.$ref)?.split('/').pop();
const quoted = (values: string[]): string[] => values.map((value) => `'${value}'`);
const unsupported = (schema: Schema): Error => new Error(`gen-api-types: unsupported schema ${JSON.stringify(schema)}`);

export const generate = (document: OpenApi): string => {
    const components = document.components.schemas;
    const component = (name: string): Schema => {
        const found = components[name];
        if (!found) throw new Error(`gen-api-types: no component ${name}`);
        return found;
    };

    // The page envelope is generic in the front end (`paged(item)`), so every PagedDtoOf* must really be that envelope.
    for (const [name, schema] of Object.entries(components)) {
        if (!name.startsWith('PagedDtoOf')) continue;
        const keys = Object.keys(schema.properties ?? {}).join();
        if (keys !== 'items,page,pageSize,total') throw new Error(`gen-api-types: ${name} is not the page envelope (${keys})`);
    }

    const responses: Schema[] = [];
    const requests: Schema[] = [];
    for (const operations of Object.values(document.paths)) {
        for (const operation of Object.values(operations)) {
            for (const body of Object.values(operation.requestBody?.content ?? {})) if (body.schema) requests.push(body.schema);
            for (const [status, response] of Object.entries(operation.responses ?? {})) {
                const schema = response.content?.['application/json']?.schema;
                if (status.startsWith('2') && schema) responses.push(schema);
            }
        }
    }

    // ---- responses: runtime schemas, dependencies first
    const emitted = new Map<string, string>();
    const value = (schema: Schema): string => {
        const name = refName(schema);
        let out: string;
        if (name) {
            emit(name);
            out = camel(name);
        } else if (schema.enum) out = `z.enum([${quoted(schema.enum).join(', ')}])`;
        else if (schema.type === 'string') out = 'z.string()';
        else if (schema.type === 'integer') out = 'z.int()';
        else if (schema.type === 'number') out = 'z.number()';
        else if (schema.type === 'boolean') out = 'z.boolean()';
        else if (schema.type === 'array' && schema.items) out = `z.array(${value(schema.items)})`;
        else throw unsupported(schema);
        return schema.nullable ? `z.nullable(${out})` : out;
    };
    const emit = (name: string): void => {
        if (emitted.has(name)) return;
        // The server writes every property, null included (no DefaultIgnoreCondition), so none is optional on the way in.
        const fields = Object.entries(component(name).properties ?? {}).map(([key, property]) => `    ${key}: ${value(property)},`);
        emitted.set(name, `export const ${camel(name)} = z.object({\n${fields.join('\n')}\n});`);
    };
    for (const schema of responses) {
        const name = refName(schema);
        if (name?.startsWith('PagedDtoOf')) value(component(name).properties!['items']!);
        else value(schema);
    }

    // ---- request bodies: types only
    const types = new Map<string, string>();
    const typeOf = (schema: Schema): string => {
        const name = refName(schema);
        let out: string;
        if (name) {
            declare(name);
            out = name;
        } else if (Object.keys(schema).length === 0)
            return 'unknown'; // any JSON: the billing webhook, which the front end never sends
        else if (schema.enum) out = quoted(schema.enum).join(' | ');
        else if (schema.type === 'string') out = schema.format === 'binary' ? 'Blob' : 'string';
        else if (schema.type === 'integer' || schema.type === 'number') out = 'number';
        else if (schema.type === 'boolean') out = 'boolean';
        else if (schema.type === 'array' && schema.items) out = `Array<${typeOf(schema.items)}>`;
        else throw unsupported(schema);
        return schema.nullable ? `${out} | null` : out;
    };
    const declare = (name: string): void => {
        if (types.has(name)) return;
        const { properties = {}, required = [] } = component(name);
        const fields = Object.entries(properties).map(([key, property]) => `    ${key}${required.includes(key) ? '' : '?'}: ${typeOf(property)};`);
        types.set(name, `export interface ${name} {\n${fields.join('\n')}\n}`);
    };
    for (const schema of requests) typeOf(schema);

    const header = `// GENERATED by scripts/gen-api-types.ts from ${SOURCE}. Do not edit: run \`npm run api:types\`.\nimport { z } from './zod';`;
    return `${[header, '// ---- response bodies', ...emitted.values(), '// ---- request bodies', ...types.values()].join('\n\n')}\n`;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const output = generate(JSON.parse(readFileSync(SOURCE, 'utf8')) as OpenApi);
    if (!process.argv.includes('--check')) writeFileSync(TARGET, output);
    else if (readFileSync(TARGET, 'utf8').replaceAll('\r\n', '\n') !== output) {
        process.stderr.write(`${TARGET} is out of date: run \`npm run api:types\`.\n`);
        process.exit(1);
    }
}
