import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Municipal arrondissements of Paris, Lyon and Marseille (IGN ADMIN EXPRESS), and the one each connection demand lies in.
 * `ign_communes` holds these cities as a single commune: a network manager organised by arrondissement needs the level below.
 * Both are filled by `pnpm cli data import arrondissements-municipaux`.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    CREATE TABLE public.ign_arrondissements_municipaux (
      insee_arm text PRIMARY KEY,
      insee_com text NOT NULL,
      nom text NOT NULL,
      geom geometry(MultiPolygon, 2154) NOT NULL
    );

    ALTER TABLE public.demands ADD COLUMN arrondissement_code text;
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE public.demands DROP COLUMN arrondissement_code;

    DROP TABLE public.ign_arrondissements_municipaux;
  `.execute(db);
}
