# Git Workflow

- **Repo**: https://github.com/incubateur-ademe/france-chaleur-urbaine
- **Branches**: `main` = production, `dev` = integration (default). Feature branches off `dev`.
- **Explicit authorization**: never create a commit or edit a pull request unless the user explicitly requests that action. A request to implement or fix code does not authorize either action.

## Flow
1. Branch from `dev`.
2. Open PR → once the CI passed, a review app is deployed on `fcu-preprod` with its own database (clone of the anonymized production, migrations of the branch applied) and its own clock; it is removed when the PR is closed.
3. CI runs on pull requests and on `dev` / `main` (`.github/workflows/ci.yml`, one linear job: audit blocking on critical vulnerabilities, lint, migrations, tests, then the build of `infra/Dockerfile`, which is the build and type check). The image is published at the end of that build and deployed by Coolify, so a published image is a commit that passed every step (see `infra/README.md`). Actions are pinned by SHA; `.github/dependabot.yml` opens npm security-update PRs as soon as a fix exists (no routine version bumps, majors are upgraded by hand) and one grouped monthly PR for the action SHAs.
4. Merge PR → `dev` auto-deploys to the preprod (https://preprod.fcu.incubateur.ademe.dev).
5. Production: fast-forward `dev` → `main` → auto-deploys to https://france-chaleur-urbaine.beta.gouv.fr. Its migrations run before the containers are replaced, so they must stay compatible with the code of the previous release.

Branch names: descriptive, no prefix convention. Commits: no strict format — explain the **why**, not the what.

## Protected files
- **Never commit**: `.env.local`, credentials, API keys (pre-commit hook: Husky + Talisman in `.husky/pre-commit`; `.gitguardian.yaml` configures GitGuardian scanning).
- **Review carefully**: `src/server/db/migrations/`, `package.json`, CI config.
- **Auto-generated (don't edit)**: `pnpm-lock.yaml`. `src/server/db/kysely/database.ts` is generated per table (`pnpm cli db:sync --single <table>`) then merged by hand to keep its type refinements — see database.md.
