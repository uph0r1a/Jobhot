// MIG-11: the app, its scripts and the vendored agent tooling are TypeScript. This keeps it that way: no JavaScript file, and no JavaScript program written
// inside a shell script, workflow, Makefile or Dockerfile. It walks the folders (like no-php.test.ts), so it also works on an unzipped copy.
//
// Exemption: the browser checks in scripts/*.py pass short JavaScript strings to Playwright's page.evaluate(). That code runs inside the page under test,
// and porting those checks to TypeScript is the owner's choice (MIG-11).
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SKIP = new Set(['node_modules', '.git', '.cache', '.vercel', 'dist', 'dist-gallery', 'test-results', 'coverage', 'bin', 'obj', 'backups']);
const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = dir === '.' ? entry.name : `${dir}/${entry.name}`;
        if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : walk(path);
        return [path];
    });
const files = walk('.');

const JAVASCRIPT_FILE = /\.(js|jsx|cjs|mjs)$/i;
const RUNS_COMMANDS = /(\.(sh|yml|yaml)|(^|\/)(Makefile|Dockerfile|package\.json)|(^|\/)\.githooks\/[^/]+)$/;
/** `node -e` / `-p`, a program fed to node on stdin, or a workflow step written in JavaScript. */
const INLINE_JAVASCRIPT = /\bnode(\s+--?[\w=-]+)*\s+(-e|-p|-pe|--eval|--print)\b|\bnode(\s+-)?\s*<<|\|\s*node(\s+-)?\s*$|actions\/github-script/m;

describe('no JavaScript (MIG-11)', () => {
    it('has no .js, .jsx, .cjs or .mjs file', () => {
        expect(files.filter((file) => JAVASCRIPT_FILE.test(file))).toEqual([]);
    });

    it('writes no JavaScript program inside a script, workflow or build file', () => {
        expect(files.filter((file) => RUNS_COMMANDS.test(file) && INLINE_JAVASCRIPT.test(readFileSync(file, 'utf8')))).toEqual([]);
    });

    it('recognises the forms it is meant to stop, and lets a TypeScript file be run', () => {
        for (const bad of ["node -e 'x()'", 'node --eval "x()"', "SMOKE=1 node -e '", 'node -p "1"', "node <<'EOF'", 'node - <<EOF', 'echo "x()" | node', 'uses: actions/github-script@v7'])
            expect(bad).toMatch(INLINE_JAVASCRIPT);
        for (const fine of ['node scripts/smoke-legal.ts', 'node "$(dirname "$0")/smoke-legal.ts"', 'node -v', 'FROM node:22-bookworm-slim AS build']) expect(fine).not.toMatch(INLINE_JAVASCRIPT);
    });
});
