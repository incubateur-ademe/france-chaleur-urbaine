# Commands

## Development
```bash
pnpm dev                 # Dev server (http://localhost:3000)
pnpm build               # Production build
PORT=3000 pnpm start     # Production server (after build)
docker compose up -d     # Local services (PostgreSQL, Mailpit)
```

## Quality (run before committing)
```bash
pnpm lint    # Biome check (pnpm lint:fix to auto-fix)
pnpm ts      # TypeScript check
pnpm test    # All tests (pnpm test <file>, pnpm test:watch, pnpm test:coverage)
```
Unit tests (`.spec.ts`) run in parallel; integration tests (`.integration.spec.ts`) run in parallel, one cloned database per worker (see `testing.md`).

On memory-constrained workstations, do not automatically run or retry `pnpm ts`: its clean step discards incremental state and a full check can exhaust RAM. Run expensive checks sequentially, limit Vitest workers and Node heap usage, and explicitly report a deferred full typecheck instead of repeatedly restarting it. Use `RAYON_NUM_THREADS=2` to limit Biome concurrency.

## Database
```bash
pnpm db:migrate          # Apply pending Kysely migrations (add `--ignore-missing` to skip migrations applied in DB but absent from the code, e.g. branch behind a shared DB)
pnpm db:migrate:down     # Rollback last migration
pnpm cli db:sync --single <table>   # Print the regenerated Kysely interface of one table, to merge by hand into database.ts (never `pnpm db:sync` alone, see database.md)
pnpm db:bootstrap        # Init local DB from production data, by bundle (fcu, fcu-volumineux, geo, tiles, externes-volumineux) then optionally table by table; `--bundle fcu` skips the prompts, `--from <environment>` picks the source (default `prod`, tunnel to its database opened beforehand)
pnpm cli db:copy <source> <target> <tables...>   # Replace the content of tables of the target environment with the source's: data only (the tables exist on both sides with the same columns), one transaction on the target, which keeps its content if anything fails. `--no-constraints` disables the target's foreign keys during the import (superuser only). Any target but `local` shows the row counts and asks to type its name
pnpm cli db:anonymize    # Pseudonymize personal data in the LOCAL db right after bootstrap (refuses any other database than a local one or fcu_template_next, the staging database of the Coolify template); non-admin accounts become <role>-<id>@fcu.local and lose their password hash, admins untouched
```
Migration workflow: add `src/server/db/migrations/YYYYMMDDHHMMSS_description.ts` → `pnpm db:migrate` → `pnpm cli db:sync --single <table>` and merge the printed interface into `database.ts` by hand (the file keeps manual refinements: TS enums, `JSONColumnType<…>`) → commit migration + types together. A migration that creates a table must also register it in `src/modules/database/commands/db-bootstrap.ts` (right bundle, FK-aware position).

## Backup
```bash
pnpm backup:prod                 # Encrypted (age) off-host copy of production (logical backup of the Scaleway managed DB, env vars, Grist, git bundle) — see scripts/backup/README.md
pnpm backup:decrypt <src> <dest> # Verify checksums and decrypt a backup folder (secret key prompted)
```

## CLI & jobs
```bash
pnpm cli                                                 # List CLI commands
pnpm cli users:add <email> <password> <role> [networks]  # role: admin|professionnel|gestionnaire; networks = CSV ids for gestionnaire
pnpm start:clock                                         # Job processor (crons + jobs)
pnpm cli openapi:generate                                    # Regenerate public/openapi-schema.yaml from zod (partner-api). Run after editing the contract.
pnpm cli data arrete-dpe:html-to-csv <page.html> <out.csv>   # Extract the arrêté DPE annex (saved Légifrance page) to a CSV to version in src/data/arrete-dpe/
pnpm cli data import arrete-dpe --file <csv> [--dry-run]     # Apply regulatory values (CO2, EnR&R, reference year) to networks, then regenerate tiles. Runbook: docs/import_arrete_dpe.md
pnpm cli data import ecoreseau [--dry-run]                  # Replace all Écoréseau labels from the two versioned 2026 CSVs (SNCU match), remove former laureates and regenerate heat-network tiles; dry-run reports matches, removals and missing SNCUs without writing
pnpm cli import:epci                                          # Reload the full EPCI list (decoupage-administratif); required for the EPCI autocomplete of permissions / custom territories
pnpm cli data import arrondissements-municipaux [--dry-run]    # Reload the 45 municipal arrondissements of Paris, Lyon and Marseille (IGN ADMIN EXPRESS, fetched from the Géoplateforme WFS) and realign `arrondissement_code` on every demand; run once after the migration is deployed, then with every IGN communes update
pnpm cli reseaux:reassign-orphan-demands [--dry-run]          # Reassign the demands pointing to a network that no longer exists (deletion made outside the admin, older orphans); the data diagnostic reports them
pnpm cli custom-territories:refresh                           # Re-resolve the custom territory recipes, then custom_territory_ids on every demand (CLI only; run after every IGN communes or `import:ept` update — the data diagnostic reports stale territories)
```

## Endpoint benchmark
```bash
pnpm bench run <environment> [--runs 10] [--filter <text>]   # Time the main endpoints of an environment (first call, median, min, max), result saved in scripts/bench/results/
pnpm bench compare <reference.json> <candidate.json>         # Median of each scenario side by side, ratio, and whether both environments answered the same body
pnpm bench sql <environment> [--runs 3] [--filter <text>] [--set jit=off work_mem=64MB]   # Explain the SQL behind the scenarios on the database of an environment: server-side time, planning, JIT and blocks read per scenario; result comparable with `compare`, plans saved next to it
```
Environments (URL + `sessionToken`: the value of the `next-auth.session-token` cookie of an admin, `__Secure-next-auth.session-token` over HTTPS, copied from the browser because of the second factor) live in `scripts/environments.json`, shared with `pnpm cli db:copy` and `pnpm db:bootstrap`, git-ignored and refused unless only its owner can read it (`chmod 600`): copy `scripts/environments.example.json`, which is read as is when the local file is missing. Without a token the scenarios that need a session are skipped; with one, the session is checked first (`/api/auth/session`) and nothing runs if it is not an admin's. Scenarios are in `scripts/bench/scenarios.ts`. `run` and `compare` are plain HTTP, sequential, with no database access; a request without an answer after 120 s is given up and its scenario reported as such. `sql` needs `databaseUrl` in the environment (open the tunnel first when the database is not reachable): it runs the services listed in `scripts/bench/sql.ts` once on that database to collect their queries, then runs each query under `EXPLAIN (ANALYZE, BUFFERS, SETTINGS)`; every session is read-only with a two-minute statement timeout.

## Email
React Email templates in `src/modules/email/`. Mailpit UI at http://localhost:8025 (SMTP :1025), started via docker compose.
