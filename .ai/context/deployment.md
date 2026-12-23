# Deployment

## Environments
| Env | Branch | Server | URL | Database |
|-----|--------|--------|-----|----------|
| Local | any | developer machine | http://localhost:3000 | local Docker Postgres |
| Review app | PR | `fcu-preprod` | `https://pr-<number>-<branch>.fcu.incubateur.ademe.dev` | own database `fcu_web-pr-<number>`, cloned from `fcu_template` (anonymized production), **migrations of the branch applied**, own clock |
| Preprod | `dev` | `fcu-preprod` | https://preprod.fcu.incubateur.ademe.dev | `fcu_preprod` |
| Production | `main` | `fcu-prod` | https://france-chaleur-urbaine.beta.gouv.fr | managed PostgreSQL `fcu-pg-prod`, database `fcu_prod` |

Everything runs on Scaleway (`fr-par`), deployed by Coolify. Production left Scalingo on 2026-12-23: nothing is deployed there anymore, and "staging" in older docs or code means the preprod. `fcu-prod` and `fcu-preprod` are the names of the two servers and their SSH host aliases. Preprod→prod is ideally a fast-forward `dev`→`main`. (Flow + CI: see git-workflow.md.)

## Publicodes dependency
- `@incubateur-ademe/france-chaleur-urbaine-publicodes` is pinned to a published npm version in `package.json`; that is what production and the preprod ship.
- `scripts/fetch-publicodes-branch.sh` (run by the CI before the checks, and by `infra/Dockerfile` before `pnpm build`) swaps it for a publicodes branch built from source when a publicodes branch has the same name as the current fcu branch (pull requests and their review apps; `dev`/`main` excluded). Otherwise no-op: PR builds stay on the npm version, so CI is deterministic and matches preprod/production. A fcu PR that needs unreleased rules opts in by creating a publicodes branch with the same name (even empty, branched from `dev`).
- `PUBLICODES_BRANCH` (forces a branch, the build fails if it does not exist) is only honored when the script is run by hand: neither the CI nor the image build passes it.
- There is no environment built with publicodes `dev` anymore: the one that ran on Scalingo was dropped with the migration.

## Hosting: Scaleway + Coolify
`infra/README.md` (French) is the reference: servers and access, dev workflow, how an environment is built and deployed, production setup, initial installation steps, choices made, what is left to do. Everything specific lives in `infra/` (Dockerfiles, Compose files, shared PostgreSQL and Mailpit, server scripts).
- **Servers**: `fcu-prod` runs the production containers only; `fcu-preprod` runs the preprod, the review apps, their shared PostgreSQL 18 and Mailpit. Both sit on a Scaleway private network and are reached over SSH through a bastion (`ssh fcu-prod`, `ssh fcu-preprod`, host aliases described in `infra/README.md`). The Coolify instance of the ADEME incubator, hosted elsewhere, drives both. The DNS zone `france-chaleur-urbaine.beta.gouv.fr` is delegated to OVH, where the team manages its records.
- **Image**: one per commit and environment, built by the CI from `infra/Dockerfile` (Node 24, `gdal-bin`, `tippecanoe`) and published on ghcr.io (tag `<commit>-<environment>`) only once every CI step passed (tests on PostgreSQL 18, like the local test database and the preprod). `NEXT_PUBLIC_*` values are inlined at build time: production ones come from the `PRODUCTION_URL` and `PRODUCTION_BUILD_ENV` repository variables, not from Coolify.
- **Preprod and review apps**: `infra/docker-compose.yml` (`db-init` → `migrate` → `web` + `clock`), one PostgreSQL 18 database per environment cloned from `fcu_template`, e-mails caught by the shared Mailpit (https://mailpit.fcu.incubateur.ademe.dev). Deployed with a few seconds of downtime.
- **Production**: two single-container Coolify applications built from `infra/prod/Dockerfile`, `web` (rolling update, one instance) and `clock`, on the managed PostgreSQL 17; e-mails through Scaleway Transactional Email. Migrations run as a step of that build (`pnpm db:migrate`), before any container is replaced: **a migration must stay compatible with the code of the previous release**. Never force-reset the production DB.
- Rollback: redeploy an older commit (its image still exists); an applied migration is not reverted.
- `fcu_template` is refreshed on demand by `infra/refresh-template.sh`, run on the server as root (`ssh fcu-preprod 'bash -s' < infra/refresh-template.sh`): production is dumped with `pg_dump` from `SOURCE_DATABASE_URL` (`/etc/fcu/refresh-template.env` on the server), restored into `fcu_template_next`, anonymized there by `pnpm cli db:anonymize` (production image, `<head of main>-prod`), vacuumed, then swapped with `fcu_template`. Only new review apps get the new data; an existing environment is reset by dropping its database and redeploying it.
- `infra/cleanup-review-databases.sh` removes only exact `fcu_web-pr-<number>` databases whose PR is explicitly closed on GitHub (unauthenticated API, checked again before each drop). A failed inventory prevents all deletions; a later failure stops the remaining drops. The script and `infra/fcu-cleanup-review-databases.{service,timer}` are installed and the timer is enabled on `fcu-preprod` for nightly cleanup at 03:30 UTC (no missed-run catch-up). Both cleanup and template refresh select the single running container with Compose service label `postgres`, without an image ancestor filter (tags can move while a container keeps the previous image); `PG_CONTAINER` overrides detection. Logs go to journald.
- `infra/copy-database.sh` copies a database into another (dump, restore as the target role, row count comparison): it moved production from Scalingo to the managed PostgreSQL.

## Background processing
- Job processor: `pnpm start:clock` (or `pnpm cli jobs start`); crons gated by `CLOCK_CRONS_ENABLE=true`.
- In a deployed container (`APP` defined) the CLI only runs `jobs` and `db:anonymize` (`DEPLOYED_COMMANDS` in `scripts/cli.ts`): every other command is developer tooling, run from a developer machine.
- Email failure collection runs in the application clock through `collectEmailDeliveryFailures` (daily at 07:00 Europe/Paris, defined in `src/modules/jobs/cron.config.ts`). Configure its TEM credentials. Errors are logged by the cron runner and sent to Sentry. A missed run waits until the next daily scan of retained provider history. See `infra/README.md`.
- Job types: `build_tiles`, `pro_eligibility_test`, `pro_eligibility_test_notify_changes`, `scan_file` (antivirus, when `FILE_SCANNER=clamav`), `parse_request_geometries` (ogr2ogr conversion of the geo files of a network change request: runs in the clock process, GDAL required there).

## Backups
- Scaleway: automatic snapshots of the managed PostgreSQL volume every 24 hours, kept 7 days, in the same region (`scw rdb snapshot list instance-id=<id>`). They restore inside Scaleway only.
- Off-host encrypted copy, run manually from a developer machine: `pnpm backup:prod` (`scripts/backup/`, README there) — creates a logical backup of `fcu_prod` on the managed instance through the `scw` CLI, exports and downloads it, plus the instance description, the deployed git ref, the Coolify environment variables (when its API access is configured), all Grist docs of the org and a git bundle; `age` encryption to the public key in `scripts/backup/.env`, secret key kept in a password manager and prompted only by `pnpm backup:decrypt`.

## Monitoring
- **Sentry** (errors, sentry.incubateur.net, betagouv/fcu-prod): init options shared by the 3 runtimes in `src/config/sentry.ts`; `environment` is `production` only on the production site (`clientConfig.isProductionSite`, derived from `NEXT_PUBLIC_SITE_URL`), `development` everywhere else. **Matomo** (stats.beta.gouv.fr), **PostHog** (product analytics, tunneled via Next rewrites), **Winston** (structured logs via the tRPC context logger — no PII).
- Local SQL logging: `LOG_SQL_QUERIES=true` (+ `LOG_SQL_QUERIES_PRETTY=true`).

## Troubleshooting
- Build fails → run `pnpm build` locally (usual causes: missing env var, type error, 8 GB limit).
- Geo tools fail → install GDAL (`ogr2ogr`, `ogrinfo`) and `tippecanoe` locally; deployed environments get them from the image (`infra/Dockerfile`).
