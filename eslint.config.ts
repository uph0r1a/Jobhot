// Lint gate (NEW-103). `npm run lint` fails on any warning (`--max-warnings 0`); do not weaken a rule to get green — fix the code.
import { createRequire } from 'node:module';
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
// typescript-eslint needs the JavaScript compiler API, which TypeScript 7 (the native compiler behind `tsc`) does not ship:
// `require('typescript')` returns a stub without createSourceFile. Hand the linter process TypeScript 6 from
// @typescript/typescript6 instead. `tsc` / `vite` are untouched. Remove this block once typescript-eslint supports TypeScript 7.
const require = createRequire(import.meta.url);
const typescriptPath = require.resolve('typescript');
require.cache[typescriptPath] = { id: typescriptPath, filename: typescriptPath, loaded: true, exports: require('@typescript/typescript6'), children: [], paths: [] } as unknown as NodeJS.Module;
const { default: tseslint } = await import('typescript-eslint');

export default tseslint.config(
    { ignores: ['dist/**', 'dist-gallery/**', 'test-results/**', 'node_modules/**', 'backend/**', 'server/**', 'public/**', 'coverage/**', '.agents/**', '.claude/**'] },

    js.configs.recommended,
    ...tseslint.configs.recommended,
    react.configs.flat.recommended,
    react.configs.flat['jsx-runtime'],
    reactHooks.configs.flat.recommended,
    jsxA11y.flatConfigs.recommended,
    { settings: { react: { version: 'detect' } } },

    {
        files: ['src/**/*.{ts,tsx}'],
        // Type information is what `no-floating-promises` needs; it reads the same project `tsc -b` checks.
        languageOptions: { globals: globals.browser, parserOptions: { project: ['./tsconfig.app.json'], tsconfigRootDir: import.meta.dirname } },
        rules: {
            // TS-16: `any` and un-awaited promises are errors. Justify an exception inline with `// eslint-disable-next-line <rule> -- <why>`; never turn the rule off here.
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-floating-promises': 'error',
            // Props are typed by TypeScript; runtime PropTypes would only duplicate them.
            'react/prop-types': 'off',
            // A <button> inside a <form> submits it unless it says otherwise (the old password-toggle bug class).
            'react/button-has-type': 'error',
            '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            // `cond && action()` and `cond ? a() : b()` as statements are the house style for short event handlers.
            '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }],
            eqeqeq: ['error', 'always'],
            'no-console': ['error', { allow: ['warn', 'error'] }],
        },
    },
    {
        files: ['*.ts', 'scripts/**/*.ts'],
        languageOptions: { globals: globals.node },
    },
    // LINT-DEBT BASELINE. These files load data with `useEffect(() => { load(); }, [load])`, where `load` sets state
    // synchronously (react-hooks/set-state-in-effect). New code is held to the rule (see hooks/useRest.ts for the pattern
    // that satisfies it). Fix a file, then delete it from this list; never add to it.
    {
        files: [
            'src/components/layout/SiteHeader.tsx',
            'src/hooks/useSavedJobs.ts',
            'src/pages/Account.tsx',
            'src/pages/Applications.tsx',
            'src/pages/Companies.tsx',
            'src/pages/JobDetail.tsx',
            'src/pages/Jobs.tsx',
            'src/pages/Landing.tsx',
            'src/pages/Saved.tsx',
        ],
        rules: { 'react-hooks/set-state-in-effect': 'off' },
    },
    // TYPE-DEBT BASELINE (MIG-09). The build/guard/test scripts were JavaScript until the TypeScript migration. They now type-check under `strict`
    // (tsconfig.scripts.json, part of `npm run typecheck`), but parameters the migration could not infer carry an explicit `any`. New code is held to
    // the rule; replace an `any` with a real type, and when this list of files is clean delete this block. Never add to it.
    {
        files: ['scripts/**/*.ts', 'eslint.config.ts'],
        rules: { '@typescript-eslint/no-explicit-any': 'off' },
    },
);
