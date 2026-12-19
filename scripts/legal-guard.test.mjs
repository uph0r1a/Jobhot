import { describe, expect, it } from 'vitest';
import { checkLegal, isProductionBuild, parseOperatorVars } from './legal-guard.mjs';

const full = { VITE_OPERATOR_NAME: 'Công ty A', VITE_OPERATOR_ADDRESS: '1 Đường B', VITE_PRIVACY_EMAIL: 'privacy@jobhot.vn' };

describe('legal guard (SEC-20, GO-07)', () => {
    it.each([[{ DEPLOY_ENV: 'production' }], [{ DEPLOY_ENV: 'prod' }], [{ VERCEL_ENV: 'production' }], [{ CONTEXT: 'production' }]])('recognises a production build from %j', (env) => {
        expect(isProductionBuild(env)).toBe(true);
    });

    it('does not block local, preview or staging builds', () => {
        for (const env of [{}, { VERCEL_ENV: 'preview' }, { DEPLOY_ENV: 'staging' }, { CONTEXT: 'deploy-preview' }]) expect(checkLegal(env)).toEqual([]);
    });

    it('fails a production build for each missing or blank operator detail', () => {
        const problems = checkLegal({ DEPLOY_ENV: 'production', VITE_OPERATOR_NAME: '  ' });
        expect(problems).toHaveLength(3);
        expect(problems.join()).toContain('VITE_OPERATOR_NAME');
        expect(problems.join()).toContain('VITE_PRIVACY_EMAIL');
    });

    it('accepts a production build with all three and rejects a malformed e-mail', () => {
        expect(checkLegal({ DEPLOY_ENV: 'production', ...full })).toEqual([]);
        expect(checkLegal({ DEPLOY_ENV: 'prod', ...full, VITE_PRIVACY_EMAIL: 'not-an-email' })).toHaveLength(1);
    });

    it('reads the three variables from a dotenv file and ignores commented lines', () => {
        const parsed = parseOperatorVars('# VITE_OPERATOR_NAME=x\nVITE_OPERATOR_NAME="Công ty A"\nVITE_PRIVACY_EMAIL=a@b.vn # note\nOTHER=1\n');
        expect(parsed).toEqual({ VITE_OPERATOR_NAME: 'Công ty A', VITE_PRIVACY_EMAIL: 'a@b.vn' });
    });
});
