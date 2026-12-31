// MIG-11: the checker bundled with the frontend-design-direction skill, after its conversion to TypeScript. Run as the skill says: `node .../check-evidence.ts`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkEvidence } from '../.agents/skills/frontend-design-direction/scripts/check-evidence';

const script = '.agents/skills/frontend-design-direction/scripts/check-evidence.ts';
const passing = { status: 'pass', evidence: 'seen' };
const report = {
    contract: 'docs/design/direction.md',
    targetViewports: ['390x844'],
    accessibility: passing,
    responsive: passing,
    contentStates: { loading: passing, empty: passing, error: passing, partial: passing, success: passing, permission: { status: 'not-applicable', reason: 'public page' } },
    renderedEvidence: [{ viewport: '390 x 844', artifact: 'shot.png', observation: 'fits' }],
};

const dir = mkdtempSync(join(tmpdir(), 'evidence-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (value: unknown) => {
    const file = join(dir, 'report.json');
    writeFileSync(file, JSON.stringify(value));
    return spawnSync(process.execPath, [script, file], { encoding: 'utf8' });
};

describe('check-evidence', () => {
    it('accepts a complete record and names what is missing from an incomplete one', () => {
        expect(checkEvidence(report)).toEqual([]);
        expect(checkEvidence({ ...report, contract: '', targetViewports: ['1440x900'] })).toEqual(['contract is required', 'renderedEvidence is missing target viewport 1440x900']);
        expect(checkEvidence([])).toEqual(['report must be an object']);
    });

    it('runs under node: exit 0 with a real artifact, 1 without it or with a path outside the report folder', () => {
        writeFileSync(join(dir, 'shot.png'), 'png');
        expect(run(report).status).toBe(0);
        expect(run({ ...report, renderedEvidence: [{ viewport: '390x844', artifact: 'missing.png', observation: 'x' }] }).status).toBe(1);
        const outside = run({ ...report, renderedEvidence: [{ viewport: '390x844', artifact: '../shot.png', observation: 'x' }] });
        expect(outside.status).toBe(1);
        expect(outside.stderr).toContain('inside the report directory');
    });

    it('is the same file in both skill folders', () => {
        expect(readFileSync(script.replace('.agents', '.claude'), 'utf8')).toBe(readFileSync(script, 'utf8'));
    });
});
