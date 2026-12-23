// SEC-25 / DEP-02: the production bundle must contain no console output and no debugger statements (API responses and user data must never end up in a
// visitor's console). vite.config.ts drops them in production builds; this proves it on the built files, so a changed build setting or a dependency that
// escapes the option fails the build instead of shipping.
//
//   node scripts/check-no-console.ts [dist-folder]        (run after `npm run build`; also runs in the web image build, CI and scripts/check.sh)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CONSOLE = /\bconsole\s*\.\s*(assert|clear|count|debug|dir|dirxml|error|group|groupCollapsed|groupEnd|info|log|table|time|timeEnd|trace|warn)\b/g;
const DEBUGGER = /\bdebugger\b/g;

/** What is left in one built file: the console calls and debugger statements, with a little context each. */
export const findLeftovers = (text: any) => {
    const found = [];
    for (const [kind, pattern] of [
        ['console', CONSOLE],
        ['debugger', DEBUGGER],
    ]) {
        for (const match of text.matchAll(pattern)) {
            found.push({ kind, text: text.slice(Math.max(0, match.index - 20), match.index + match[0].length + 20).replace(/\s+/g, ' ') });
        }
    }
    return found;
};

/** Every .js and .mjs file under the folder, recursively. */
const scripts = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return scripts(path);
        return /\.m?js$/.test(entry.name) ? [path] : [];
    });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const dist = resolve(process.argv[2] ?? 'dist');
    if (!existsSync(dist)) {
        console.error(`check-no-console: ${dist} does not exist; run \`npm run build\` first.`);
        process.exit(2);
    }
    const files = scripts(dist);
    if (files.length === 0) {
        console.error(`check-no-console: no JavaScript found in ${dist}; refusing to pass on an empty build.`);
        process.exit(2);
    }
    let failures = 0;
    for (const file of files) {
        for (const leftover of findLeftovers(readFileSync(file, 'utf8'))) {
            failures++;
            console.error(`  ${file.replace(dist, 'dist')}: ${leftover.kind} left in the bundle: ...${leftover.text}...`);
        }
    }
    if (failures > 0) {
        console.error(`check-no-console: ${failures} console/debugger leftover(s). vite.config.ts must drop them in production builds (SEC-25).`);
        process.exit(1);
    }
    console.log(`check-no-console: ${files.length} file(s), no console output or debugger statements.`);
}
