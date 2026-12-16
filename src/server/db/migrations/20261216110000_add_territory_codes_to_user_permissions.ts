import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Optional restriction of a network permission to territories (INSEE codes of communes or municipal arrondissements):
 * the account then only sees, processes and is notified of the demands of the network lying in one of them.
 * Null, the default, keeps the permission on the whole network.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE public.user_permissions
      ADD COLUMN territory_codes text[],
      ADD CONSTRAINT user_permissions_territory_codes_check CHECK (
        territory_codes IS NULL
        OR (type IN ('reseau_de_chaleur', 'reseau_en_construction') AND cardinality(territory_codes) > 0)
      );
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE public.user_permissions
      DROP CONSTRAINT user_permissions_territory_codes_check,
      DROP COLUMN territory_codes;
  `.execute(db);
}
