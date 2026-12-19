# Runbook: CI/CD with GitHub Actions (DEP-08)

What happens on a pull request, what happens on a merge, how to roll back, and the one-time set-up that only you can do (GitHub settings, a server user, two keys). Nothing in
this runbook has run against a real GitHub repository or a real server yet: the workflows are linted (`bash scripts/lint-workflows.sh`) and their policy and scripts are tested
(`npx vitest run scripts/cd-workflow.test.mjs`, `bash scripts/test-ci-deploy.sh`), but a workflow can only really run on GitHub. Section 5 is the first-run checklist.

## 1. The pipeline

| When | Workflow | What it does |
|---|---|---|
| Every pull request, and every push to `main` | `ci.yml` (name `CI`) | front end: typecheck, lint, format, tests, build, `npm audit`; back end: `dotnet build` (warnings are errors), `dotnet list package --vulnerable`, `dotnet test`, the end-to-end harness; database patches and EF mapping on MariaDB; the web, API and proxy images build, start and pass their checks; Trivy image scan; the secret scan (full history); actionlint on the workflows |
| CI finished green on a push to `main` | `cd.yml` (name `CD`) | **images**: builds the proxy, API and web images once and pushes them to GHCR as `ghcr.io/<owner>/jobhot-{proxy,api,web}:<full commit SHA>`; **staging**: deploys that tag automatically; **production**: deploys the same tag after someone approves the `production` environment |
| You start it | `rollback.yml` | puts the previous release (or the tag you name) back on staging or production, through the same environment and approval |

Properties worth knowing: the same three images go to staging and production (nothing is rebuilt in between); the tag is the commit SHA, never `latest`; CD starts only from a CI run that
finished green, on a push to `main`, and builds that run's own commit; a deploy runs `deploy/ops.sh` on the server, which pulls the images, waits for healthy services, runs the full
smoke test and **puts the previous tag back by itself** when anything fails, which turns the job red; two deploys to one environment never overlap.

## 2. One-time set-up: the server

Do this on both the staging host and the production host (they are different hosts: `docs/runbook-release.md`). Replace `/opt/jobhot` if the project lives elsewhere.

1. A deploy user (not root, member of the `docker` group, no password) with the repository checked out in `/opt/jobhot`, read access to the repository through a **read-only deploy key** (GitHub: repository Settings, Deploy keys, "Allow write access" off), and `deploy/staging.env` or `deploy/prod.env` (mode 600) as in `docs/configuration.md`.
   Put `JOBHOT_REGISTRY=ghcr.io/<owner in lower case>/` (with the trailing slash) in that env file: it is how compose finds the images the pipeline pushed.
2. A registry login for pulls, once, as the deploy user: `docker login ghcr.io -u <your github user>` with a **personal access token (classic) that has only `read:packages`**. (Or make the three packages public, which exposes nothing secret but your operator details; then no login is needed.) The first CD run creates the packages: link them to the repository in their settings if GitHub did not.
3. The CI key. On your own machine: `ssh-keygen -t ed25519 -f jobhot-ci-deploy -C github-actions-deploy -N ""`. On the server, in the deploy user's `~/.ssh/authorized_keys`, one line (the public key after the options):
   `restrict,command="/opt/jobhot/deploy/ci-entry.sh" ssh-ed25519 AAAA... github-actions-deploy`
   `restrict` switches off the terminal, forwarding and the agent; `command=` means this key can run nothing but `deploy/ci-entry.sh`, which accepts only `deploy <env> <40-hex sha>`, `rollback <env> [tag]` and `releases <env>`, refuses anything with other characters, deploys only commits that are on `origin/main`, and runs one request at a time. Test it: `ssh -i jobhot-ci-deploy deploy@<host> "releases staging"` prints the release history (or "no release recorded yet"); `ssh -i jobhot-ci-deploy deploy@<host> "id"` must be refused.
4. The host key for the workflow: `ssh-keyscan -t ed25519 <host>`, then compare the fingerprint with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the server. The line you checked goes into `DEPLOY_KNOWN_HOSTS`; the workflow never accepts a host key on first sight.

## 3. One-time set-up: GitHub

1. **Environments** (repository Settings, Environments): create `staging` and `production`.
   - `production`: **required reviewers** (you, plus one more person if you have one), "Prevent self-review" if there are two of you, optionally a wait timer, and **Deployment branches: only `main`**.
   - `staging`: no reviewers (it deploys by itself); also restricted to `main`.
2. **Environment secrets**, in each environment (different values: staging and production are different servers and different keys): `DEPLOY_HOST` (name or address), `DEPLOY_USER`, `DEPLOY_SSH_KEY` (the private key file's whole content), `DEPLOY_KNOWN_HOSTS` (the checked line), and optionally `DEPLOY_PORT`. **Deploy credentials live only here**: not in repository secrets, not in variables, not in the repository.
3. **Repository variables** (Settings, Secrets and variables, Actions, Variables; these are public values, the legal pages print them): `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS`, `VITE_PRIVACY_EMAIL`, optionally `VITE_API_BASE`; and per environment a variable `SITE_URL` (for example `https://staging.jobhot.example`), shown as the deployment's link. The web build refuses to run without the three operator values (`scripts/legal-guard.mjs`).
4. **Branch protection** on `main` (Settings, Branches): require a pull request, require the status checks to pass (select every job of `CI`: Front end, Back end, Database, Seed, Web image, API image, Proxy image, Image scan, Secret scan, Workflows, and the others listed there), no force pushes. Without it, "CI is green" does not stop a merge and the pipeline is advice, not a gate.
5. **Actions settings**: "Workflow permissions" to read-only by default (the workflows ask for `packages: write` only in the job that pushes), and "Require approval for first-time contributors" for forks.

## 4. Rolling back

- From GitHub: Actions, **Rollback**, Run workflow, choose the environment, leave the tag empty for "the release before the current one" (or give an image tag). From a terminal: `gh workflow run rollback.yml -f environment=production`. Production still needs the environment approval.
- From the server: `make rollback ENV=prod CONFIRM=prod` (or `ENV=staging`); `make rollback ENV=prod TAG=<tag> CONFIRM=prod` for a named tag. `ssh deploy@<host> "releases production"` (with the CI key) or `cat deploy/.state/prod.releases` shows what ran, in order.
- **Database migrations are not undone** (they only go forward). If the newer release added a migration that the older one cannot live with, restore the backup taken before the deploy (`docs/runbook-backup.md`). Take one before every production deploy that carries a migration.
- A deploy that fails its smoke test has already rolled itself back; the red job and the log (`make logs ENV=prod`) tell you why. Fix forward with a new commit.

## 5. First run: what to check

1. Merge a trivial change. In Actions: CI goes green, then `CD` starts by itself. If it never starts, the CI workflow is not named `CI` or the push was not to `main`.
2. `images`: three `docker push` lines succeed; the job summary names the registry prefix; compare it with `JOBHOT_REGISTRY` on the servers.
3. `staging`: the log shows `ci-ssh: deploy staging <sha>`, then the ops.sh output (pull, start, "the site answers", the smoke test). The deployment link in the run points at `SITE_URL`.
4. `production`: waits for approval (the reviewers get a message). Approve; it deploys the same tag. Open the site; check `/status` (`docs/monitoring.md`).
5. Run **Rollback** for staging once, with an empty tag: it goes to the previous tag and the smoke test passes; deploy forward again by re-running the `staging` job (or merging the next change).
6. Break it on purpose once on staging (a commit whose web image has no root element, or the API with a wrong connection string): the deploy must fail, the stack must be back on the previous tag, the job must be red.

## 6. What this does not do

- It does not run the database patches by itself: the `migrate` service of the compose stack does, before the API starts (`DEP-06`).
- It does not scan the pushed images again: CI scans the same Dockerfiles (`image-scan`), and `image-scan.yml` re-scans on a schedule.
- It does not sign images or attach provenance (an upgrade for later).
- It cannot be tested end to end without a real repository and servers: section 5 is that test.
