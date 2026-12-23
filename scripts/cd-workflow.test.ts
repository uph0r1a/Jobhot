// DEP-08: the policy of the CI/CD workflows, checked as text (a workflow cannot be run before it is merged, so what must never change is pinned here; syntax is `scripts/lint-workflows.sh`).
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const workflows = readdirSync(resolve(process.cwd(), '.github/workflows')).filter((f) => f.endsWith('.yml'));

/** The text of one job: from `  name:` under `jobs:` to the next job. */
const job = (text: string, name: string) => {
    const body = text.slice(text.indexOf('\njobs:'));
    const start = body.search(new RegExp(`^  ${name}:\\s*$`, 'm'));
    if (start < 0) throw new Error(`no job ${name}`);
    const rest = body.slice(start + 1);
    const next = rest.slice(1).search(/^ {2}[A-Za-z0-9_-]+:\s*$/m);
    return next < 0 ? rest : rest.slice(0, next + 1);
};
const runBodies = (text: string) => [...text.matchAll(/^\s+run: (?:\|\n((?:\s{10,}.*\n?|\n)+)|(.*))$/gm)].map((m) => m[1] ?? m[2]);

describe('every workflow', () => {
    it('never uses pull_request_target and never runs untrusted code with secrets', () => {
        for (const f of workflows) expect(read(`.github/workflows/${f}`), f).not.toMatch(/pull_request_target/);
    });

    it('starts from no permissions: the top level is restricted and each job asks for what it needs', () => {
        for (const f of ['cd.yml', 'rollback.yml']) {
            const text = read(`.github/workflows/${f}`);
            expect(text, f).toMatch(/^permissions: \{\}$/m);
        }
        expect(read('.github/workflows/ci.yml')).toMatch(/^permissions:\n {2}contents: read$/m);
    });

    it('CD and rollback pin every action to a commit (the only one used is actions/checkout)', () => {
        for (const f of ['cd.yml', 'rollback.yml']) {
            const uses = [...read(`.github/workflows/${f}`).matchAll(/^\s+- uses: (\S+)(.*)$/gm)];
            expect(uses.length, f).toBeGreaterThan(0);
            for (const [, ref, rest] of uses) {
                expect(ref, f).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
                expect(rest, f).toMatch(/# v\d+\.\d+\.\d+/);
            }
        }
    });

    it('never puts a secret into the text of a script: secrets reach the steps through env only', () => {
        for (const f of workflows) for (const body of runBodies(read(`.github/workflows/${f}`))) expect(body, f).not.toMatch(/\$\{\{\s*secrets\./);
    });

    it('never puts a user-controlled expression into the text of a script', () => {
        for (const f of workflows) for (const body of runBodies(read(`.github/workflows/${f}`))) expect(body, f).not.toMatch(/\$\{\{\s*(inputs|github\.event|github\.head_ref)/);
    });
});

describe('PR and main checks (ci.yml)', () => {
    const ci = read('.github/workflows/ci.yml');

    it('runs on every pull request and on main', () => {
        expect(ci).toMatch(/on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:/);
    });

    it('covers typecheck, lint, tests, build and npm audit in the front-end job', () => {
        const j = job(ci, 'frontend');
        for (const cmd of ['npm run typecheck', 'npm run lint', 'npm test', 'npm audit --audit-level=high']) expect(j).toContain(cmd);
        expect(j).toMatch(/npm run build/);
    });

    it('covers dotnet build, dotnet test and the vulnerable-package list in the back-end job', () => {
        const j = job(ci, 'backend');
        for (const cmd of ['dotnet build', 'dotnet test', 'dotnet list backend/JobHot.slnx package --vulnerable --include-transitive']) expect(j).toContain(cmd);
    });

    it('has the secret scan, the image builds, the image scan and the workflow lint', () => {
        expect(job(ci, 'secrets')).toContain('gitleaks');
        expect(job(ci, 'secrets')).toContain('fetch-depth: 0');
        expect(job(ci, 'web-image')).toContain('smoke-web-image.sh');
        expect(job(ci, 'api-image')).toContain('smoke-api-image.sh');
        expect(job(ci, 'proxy-image')).toContain('smoke-caddy-image.sh');
        expect(job(ci, 'image-scan')).toContain('scan-images.sh');
        expect(job(ci, 'workflows')).toContain('lint-workflows.sh');
        expect(job(ci, 'workflows')).toContain('test-ci-deploy.sh');
    });

    it('is named CI, which is what the CD workflow waits for', () => {
        expect(ci).toMatch(/^name: CI$/m);
    });
});

describe('CD (cd.yml)', () => {
    const cd = read('.github/workflows/cd.yml');

    it("starts only from a finished CI run on a push to main, and builds that run's own commit", () => {
        expect(cd).toMatch(/on:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]\n {4}branches: \[main\]/);
        const images = job(cd, 'images');
        expect(images).toContain("github.event.workflow_run.conclusion == 'success'");
        expect(images).toContain("github.event.workflow_run.event == 'push'");
        expect(images).toContain('ref: ${{ github.event.workflow_run.head_sha }}');
        expect(images).toMatch(/\[\[ "\$SHA" =~ \^\[0-9a-f\]\{40\}\$ \]\]/);
    });

    it('pushes the three images to GHCR with the commit SHA as the tag, never latest, and builds the web image on the pushed proxy image', () => {
        const images = job(cd, 'images');
        expect(images).toMatch(/packages: write/);
        for (const name of ['jobhot-proxy', 'jobhot-api', 'jobhot-web']) {
            expect(images).toContain(`docker build`);
            expect(images).toContain('docker push "${PREFIX}' + name + ':${TAG}"');
        }
        expect(cd).not.toMatch(/:latest|latest"/);
        expect(images).toContain('--build-arg "PROXY_IMAGE=${PREFIX}jobhot-proxy:${TAG}"');
        expect(images).toContain('--build-arg DEPLOY_ENV=production');
        for (const v of ['VITE_OPERATOR_NAME', 'VITE_OPERATOR_ADDRESS', 'VITE_PRIVACY_EMAIL']) expect(images).toContain(`${v}: \${{ vars.${v} }}`);
        expect(images).toContain('ghcr.io/${GITHUB_REPOSITORY_OWNER,,}/');
        expect(images).toMatch(/docker login ghcr\.io[^\n]*--password-stdin/);
    });

    it('deploys to staging by itself and to production only after staging, through the production environment', () => {
        const staging = job(cd, 'staging');
        const production = job(cd, 'production');
        expect(staging).toMatch(/needs: images/);
        expect(staging).toMatch(/environment:\n {6}name: staging/);
        expect(production).toMatch(/needs: \[images, staging\]/);
        expect(production).toMatch(/environment:\n {6}name: production/);
        expect(staging).toContain('deploy/ci-ssh.sh deploy staging "$TAG"');
        expect(production).toContain('deploy/ci-ssh.sh deploy production "$TAG"');
        expect(job(cd, 'images')).not.toMatch(/environment:/);
    });

    it('deploys the tag that was built, and never two deploys to one environment at once', () => {
        for (const name of ['staging', 'production']) {
            const j = job(cd, name);
            expect(j).toContain('TAG: ${{ needs.images.outputs.tag }}');
            expect(j).toMatch(new RegExp(`concurrency:\\n {6}group: deploy-${name}\\n {6}cancel-in-progress: false`));
        }
    });

    it('takes the deploy credentials from the environment secrets and from nowhere else', () => {
        for (const name of ['staging', 'production']) {
            const j = job(cd, name);
            for (const s of ['DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_SSH_KEY', 'DEPLOY_KNOWN_HOSTS']) expect(j).toContain(`${s}: \${{ secrets.${s} }}`);
        }
        expect(job(cd, 'images')).not.toMatch(/DEPLOY_(HOST|USER|PORT|SSH_KEY|KNOWN_HOSTS)/);
        expect(read('.env.example')).not.toMatch(/DEPLOY_SSH_KEY|BEGIN OPENSSH PRIVATE KEY/);
    });
});

describe('rollback (rollback.yml)', () => {
    const rb = read('.github/workflows/rollback.yml');

    it('is started by hand only, goes through the chosen environment (so production still needs approval) and keeps deploys and rollbacks apart', () => {
        expect(rb).toMatch(/^on:\n {2}workflow_dispatch:/m);
        expect(rb).not.toMatch(/^\s+(push|pull_request|schedule|workflow_run):/m);
        expect(rb).toContain('environment: ${{ inputs.environment }}');
        expect(rb).toContain('options: [staging, production]');
        expect(rb).toMatch(/concurrency:\n {6}group: deploy-\$\{\{ inputs\.environment \}\}\n {6}cancel-in-progress: false/);
        expect(rb).toContain('deploy/ci-ssh.sh rollback "$TARGET" "$TAG"');
    });
});

describe('the SSH side', () => {
    it('the runner script checks the host key strictly and takes the key from a temporary file', () => {
        const s = read('deploy/ci-ssh.sh');
        expect(s).toContain('StrictHostKeyChecking=yes');
        expect(s).not.toMatch(/StrictHostKeyChecking=no|UserKnownHostsFile=\/dev\/null/);
        expect(s).toContain('BatchMode=yes');
        expect(s).toMatch(/trap 'rm -rf "\$dir"' EXIT/);
        expect(s).not.toMatch(/^\s*set -x|set -o xtrace/m);
    });

    it('the server script is a forced command that accepts three requests and nothing else', () => {
        const s = read('deploy/ci-entry.sh');
        expect(s).toContain('SSH_ORIGINAL_COMMAND');
        expect(s).toMatch(/\[\[ "\$cmd" =~ \^\[A-Za-z0-9\\ \._-\]\+\$ \]\]/);
        expect(s).toMatch(/deploy\)[\s\S]*rollback\)[\s\S]*releases\)/);
        expect(s).toContain('git merge-base --is-ancestor "$tag" origin/main');
        expect(s).not.toMatch(/\beval\b|\bbash -c\b|\bsh -c\b/);
    });

    it('the docs name every secret and variable the workflows use', () => {
        const doc = read('docs/runbook-cicd.md');
        for (const word of [
            'DEPLOY_HOST',
            'DEPLOY_USER',
            'DEPLOY_SSH_KEY',
            'DEPLOY_KNOWN_HOSTS',
            'DEPLOY_PORT',
            'VITE_OPERATOR_NAME',
            'VITE_OPERATOR_ADDRESS',
            'VITE_PRIVACY_EMAIL',
            'SITE_URL',
            'restrict,command=',
            'required reviewers',
            'docker login ghcr.io',
            'JOBHOT_REGISTRY',
            'rollback.yml',
            'branch protection',
        ])
            expect(doc.toLowerCase(), word).toContain(word.toLowerCase());
    });
});
