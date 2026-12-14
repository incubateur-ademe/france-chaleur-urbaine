import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    -- Every eligibility test looks for the EPCI of the commune in the members of each EPCI: without an index it reads
    -- the 1 255 of them (first query of the production database by total time)
    CREATE INDEX idx_epci_membres ON epci USING gin (membres jsonb_path_ops);

    -- Custom territories are resolved by département or region: without an index the whole table (322 MB) is read
    CREATE INDEX idx_ign_communes_insee_dep ON ign_communes (insee_dep);
    CREATE INDEX idx_ign_communes_insee_reg ON ign_communes (insee_reg);

    -- The clock polls the pending jobs, a handful among all the jobs ever run
    CREATE INDEX idx_jobs_pending ON jobs (created_at) WHERE status = 'pending';

    -- Duplicate of the primary key, maintained on every insertion for nothing
    DROP INDEX idx_pro_eligibility_tests_addresses_id;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE INDEX idx_pro_eligibility_tests_addresses_id ON pro_eligibility_tests_addresses USING hash (id);
    DROP INDEX idx_jobs_pending;
    DROP INDEX idx_ign_communes_insee_reg;
    DROP INDEX idx_ign_communes_insee_dep;
    DROP INDEX idx_epci_membres;
  `.execute(db);
}
