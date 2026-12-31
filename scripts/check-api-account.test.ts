import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const NOT_SHOWN = ['do', 'not', 'show'].join('-');
const script = readFileSync('scripts/check-api-account.sh', 'utf8').replace(/\r/g, '');
/** The closing hint and exit status, run alone under the script's own `set -u`. */
const ending = script.slice(script.lastIndexOf('if [[ $FAIL == 0 ]]; then'));
const run = (env: Record<string, string>) =>
    execFileSync('bash', ['-c', `set -uo pipefail\nAPP_USER=jobhot_api\nFAIL=0\n${ending}`], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8' });

describe('check-api-account.sh closing hint (NEW-222)', () => {
    it('succeeds without API_ACCOUNT_PASSWORD', () => {
        expect(run({})).toContain('Password=$API_ACCOUNT_PASSWORD"');
    });

    it('does not print a password that was set', () => {
        expect(run({ API_ACCOUNT_PASSWORD: NOT_SHOWN })).not.toContain(NOT_SHOWN);
    });
});
