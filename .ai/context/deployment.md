# Deployment

## Environments
| Env | Branch | Database |
|-----|--------|----------|
| Local | any | local Docker Postgres |
| Review app | PR | **shared dev DB, migrations disabled** |
| Staging | `dev` | dedicated staging DB |
| Publicodes dev (`france-chaleur-urbaine-dev-publicodes`) | `dev` + `PUBLICODES_BRANCH=dev` | **shared staging DB, migrations disabled** (`IS_REVIEW_APP=true`) |
| Production | `main` | production DB (france-chaleur-urbaine.beta.gouv.fr) |

Scalingo spawns a review app per PR. Staging→prod is ideally a fast-forward `dev`→`main`. (Flow + CI: see git-workflow.md.)

## Publicodes dependency
- `@incubateur-ademe/france-chaleur-urbaine-publicodes` is pinned to a published npm version in `package.json`; that is what prod and staging ship.
- `scripts/fetch-publicodes-branch.sh` (run by `scalingo-postbuild` and CI before `pnpm build`) swaps it for a publicodes branch built from source when: `PUBLICODES_BRANCH` is set (build fails if the branch does not exist), or a publicodes branch has the same name as the current fcu branch (CI and review apps; `dev`/`main` excluded). Otherwise no-op: PR builds stay on the npm version, so CI is deterministic and matches staging/prod. A fcu PR that needs unreleased rules opts in by creating a publicodes branch with the same name (even empty, branched from `dev`); to preview publicodes `dev` on a single review app, set `PUBLICODES_BRANCH=dev` by hand on that app.
- The publicodes dev app deploys fcu `dev` with `PUBLICODES_BRANCH=dev`: redeployed on every fcu `dev` push (Scalingo SCM link) and on every publicodes `dev` push (`build.yaml` of the publicodes repo triggers a Scalingo deployment of fcu `dev`). Never deploy it from a dedicated fcu branch: it would lag behind the staging DB schema.

## Hosting: Scalingo (osc-fr1, app `france-chaleur-urbaine`)
- **Buildpacks, order matters**: `apt-buildpack` (GDAL) → `france-chaleur-urbaine-scalingo-buildpack` (Tippecanoe) → `nodejs-buildpack`.
- **Required env vars** (for GDAL/proj):
  ```bash
  LD_LIBRARY_PATH=/app/.apt/usr/lib/x86_64-linux-gnu/blas/:/app/.apt/usr/lib/x86_64-linux-gnu/lapack/
  PROJ_LIB=/app/.apt/usr/share/proj
  ```
- Migrations run on deploy (prod + staging) via `pnpm db:migrate`; **disabled on review apps**. Never force-reset the production DB.
- Rollback via the Scalingo dashboard. Deploy notifications → Mattermost.

## Background processing
- Job processor: `pnpm start:clock` (or `pnpm cli jobs start`); crons gated by `CLOCK_CRONS_ENABLE=true`.
- In a deployed container (`APP` defined) the CLI only runs `jobs` and `db:anonymize` (`DEPLOYED_COMMANDS` in `scripts/cli.ts`): every other command is developer tooling, run from a developer machine.
- Email failure collection runs in the application clock through `collectEmailDeliveryFailures` (daily at 07:00 Europe/Paris, defined in `src/modules/jobs/cron.config.ts`). Configure its TEM credentials. Errors are logged by the cron runner and sent to Sentry. A missed run waits until the next daily scan of retained provider history. See `infra/README.md`.
- Job types: `build_tiles`, `pro_eligibility_test`, `pro_eligibility_test_notify_changes`, `scan_file` (antivirus, when `FILE_SCANNER=clamav`), `parse_request_geometries` (ogr2ogr conversion of the geo files of a network change request: runs in the clock process, GDAL required there).

## Backups
- Scalingo: daily automatic PostgreSQL backups (`scalingo --app france-chaleur-urbaine --addon <id> backups`).
- Off-Scalingo encrypted copy, run manually: `pnpm backup:prod` (`scripts/backup/`, README there) — latest Scalingo DB backup, env vars + deployed git ref, all Grist docs of the org, git bundle; `age` encryption to the public key in `scripts/backup/.env`, secret key kept in a password manager and prompted only by `pnpm backup:decrypt`.

## Coolify (preprod and review apps; production in progress)
- Preprod and review apps run on a Scaleway VPS driven by Coolify. Production is being set up on a second server driven by the same Coolify instance (two single-container applications built from `infra/prod/Dockerfile`, `web` with a rolling update and `clock`, on a managed PostgreSQL); the production users reach stays on Scalingo until the cutover. Everything specific lives in `infra/` (Dockerfile, Compose files, shared PostgreSQL and Mailpit); `infra/README.md` (French) is the reference: dev workflow, how an environment is built and deployed, Coolify and server settings, target production setup, choices made.
- One image per commit and environment built by the CI (tag `<commit>-<environment>`), one PostgreSQL 18 database per environment cloned from `fcu_template`, an image is published and deployed only once every CI step passed.
- `infra/copy-database.sh` copies a database into another (dump, restore as the target role, row count comparison): the tool to move production to the managed PostgreSQL.
- `fcu_template` is refreshed on demand by `infra/refresh-template.sh`, run on the server as root (`ssh root@preprod.fcu.incubateur.ademe.dev 'bash -s' < infra/refresh-template.sh`): production is dumped with `pg_dump` from `SOURCE_DATABASE_URL` (`/etc/fcu/refresh-template.env` on the server), restored into `fcu_template_next`, anonymized there by `pnpm cli db:anonymize` (production image, `<head of main>-prod`), vacuumed, then swapped with `fcu_template`. Only new review apps get the new data; an existing environment is reset by dropping its database and redeploying it.

- `infra/cleanup-review-databases.sh` removes only exact `fcu_web-pr-<number>` databases whose PR is explicitly closed on GitHub (unauthenticated API, checked again before each drop). A failed inventory prevents all deletions; a later failure stops the remaining drops. The script and `infra/fcu-cleanup-review-databases.{service,timer}` are installed and the timer is enabled on preprod for nightly cleanup at 03:30 UTC (no missed-run catch-up). Both cleanup and template refresh select the single running container with Compose service label `postgres`, without an image ancestor filter (tags can move while a container keeps the previous image); `PG_CONTAINER` overrides detection. Logs go to journald; see `infra/README.md`.

## Monitoring
- **Sentry** (errors, sentry.incubateur.net, betagouv/fcu-prod): init options shared by the 3 runtimes in `src/config/sentry.ts`; `environment` is `production` only on the production site (`clientConfig.isProductionSite`, derived from `NEXT_PUBLIC_SITE_URL`), `development` everywhere else. **Matomo** (stats.beta.gouv.fr), **PostHog** (product analytics, tunneled via Next rewrites), **Winston** (structured logs via the tRPC context logger — no PII).
- Local SQL logging: `LOG_SQL_QUERIES=true` (+ `LOG_SQL_QUERIES_PRETTY=true`).

## Troubleshooting
- Build fails → run `pnpm build` locally (usual causes: missing env var, type error, 8 GB limit).
- Geo tools fail → install GDAL (`ogr2ogr`, `ogrinfo`) and `tippecanoe` locally; buildpacks on Scalingo.
