import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE public.demands ADD COLUMN awareness_source text, ADD COLUMN awareness_detail text;
    ALTER TABLE public.demands_chaleur_renouvelable ADD COLUMN awareness_source text, ADD COLUMN awareness_detail text;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE public.demands DROP COLUMN awareness_source, DROP COLUMN awareness_detail;
    ALTER TABLE public.demands_chaleur_renouvelable DROP COLUMN awareness_source, DROP COLUMN awareness_detail;
  `.execute(db);
}
