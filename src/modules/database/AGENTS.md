# database module

> Developer tooling for database operations: copy tables between environments, bootstrap and anonymize a local database, regenerate the Kysely types.

## Structure

```
database/
├── AGENTS.md
├── commands.ts                # registerDatabaseCommands: db:bootstrap, db:copy, db:anonymize, db:sync
└── commands/
    ├── db-copy.ts             # copyTables: replaces the content of tables of one environment with another's
    └── db-bootstrap.ts        # table registry (allDatabaseTables, bootstrapBundles) and the bundle/table prompt
```

## Purpose and boundaries

The module is developer tooling only: every file is a CLI command (`commands.ts`, `commands/`), so nothing but `scripts/cli.ts` may import it (lint rule `noRestrictedImports`, see `architecture.md`). It owns no table, no tRPC route and no Zod schema.

- The command names keep their historical `db:` prefix instead of the module namespace: scripts and runbooks call them (`pnpm db:bootstrap`, `infra/refresh-template.sh`).
- Environments (name → `databaseUrl`) are read by `scripts/environments.ts` from `scripts/environments.json`, git-ignored and refused unless only its owner can read it.
- `copyTables` runs pg_dump and psql 18 in a container (the client must be at least as recent as the most recent server), data only, in one transaction on the target, committed only once the dump ended without error. Passwords reach the clients through their environment, never their arguments. Any target but `local` shows the row counts and asks to type its name; the foreign keys that would cascade from the emptied tables are listed first.
- `commands/db-bootstrap.ts`: **every new table must be registered in `allDatabaseTables`**: a compile-time check (`UnregisteredTables`) makes `pnpm ts` fail with the missing table's name (see `database.md`, migrations rule 6). Type-only import of `DB`.
- `db:anonymize` only registers the command: the anonymization itself lives in `src/server/db/anonymize.ts`, because it also runs from the production image (`infra/refresh-template.sh`). It is the only command of the module allowed in a deployed container (`DEPLOYED_COMMANDS` in `scripts/cli.ts`).

## Dependencies

`pg` and `prompts`, Docker for `copyTables`, `@cli/environments`, `src/server/db/anonymize.ts`.

## Usage

```bash
pnpm cli db:copy local preprod reseaux_de_chaleur        # asks to type "preprod" after showing the row counts
pnpm cli db:copy prod local --no-constraints demands
pnpm db:bootstrap --from prod --bundle fcu
```
