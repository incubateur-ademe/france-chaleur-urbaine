import type { ExpressionBuilder, Kysely } from 'kysely';

import { syncDemandCustomTerritoryIds } from '@/modules/custom-territories/server/service';
import { type DB, kdb, sql } from '@/server/db/kysely';

/**
 * Sets every territory column of a demand from its coordinates: at its creation, and again each time its address is
 * corrected. A territory the new coordinates no longer belong to is cleared.
 */
export const fillDemandTerritoryFromCoords = async (demandId: string, lon: number, lat: number) => {
  // Commune, département, région, EPCI in one query via ign_communes; the left join clears them when no commune contains the point
  await sql`
    UPDATE demands d SET
      commune_code = c.insee_com,
      departement_code = c.insee_dep,
      region_code = c.insee_reg,
      epci_code = c.siren_epci
    FROM (SELECT 1) AS one
    LEFT JOIN ign_communes c ON ST_Contains(c.geom, ST_Transform(ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), 2154))
    WHERE d.id = ${demandId}
  `.execute(kdb);

  // EPT via membres JSONB (Île-de-France only), null elsewhere
  await sql`
    UPDATE demands d SET ept_code = (
      SELECT e.code
      FROM ept e
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(e.membres) m WHERE m->>'code' = d.commune_code)
      LIMIT 1
    )
    WHERE d.id = ${demandId}
  `.execute(kdb);

  await syncDemandCommuneTerritories(demandId);
};

/**
 * Territories derived from the commune stored on the demand (custom territories, municipal arrondissement). To call
 * wherever `commune_code` is written, so that every entry point leaves the same territory on a demand.
 */
export const syncDemandCommuneTerritories = async (demandId: string, db: Kysely<DB> = kdb) => {
  await syncDemandCustomTerritoryIds('demands', demandId, db);
  await syncDemandArrondissementCodes(db, demandId);
};

/**
 * Municipal arrondissement of a demand: among the arrondissements of its commune (Paris, Lyon and Marseille only), the
 * nearest to its coordinates, i.e. the one that contains them. Taking the nearest instead of the containing one keeps an
 * address attached when the arrondissement and commune layers do not share the exact same border.
 */
const arrondissementCodeOfDemand = (eb: ExpressionBuilder<DB, 'demands'>) => {
  const legacyValues = eb.ref('demands.legacy_values');
  const coordinates = sql`ST_Transform(ST_SetSRID(ST_MakePoint((${legacyValues}->>'Longitude')::float8, (${legacyValues}->>'Latitude')::float8), 4326), 2154)`;
  return (
    eb
      .selectFrom('ign_arrondissements_municipaux as arrondissement')
      .select('arrondissement.insee_arm')
      .whereRef('arrondissement.insee_com', '=', 'demands.commune_code')
      // without coordinates every distance is null and the order would pick an arbitrary arrondissement
      .where(sql<boolean>`${coordinates} is not null`)
      .orderBy((order) => sql`ST_Distance(${order.ref('arrondissement.geom')}, ${coordinates})`)
      .orderBy('arrondissement.insee_arm')
      .limit(1)
  );
};

/**
 * Stores on the demands the municipal arrondissement they lie in (null outside Paris, Lyon and Marseille), from their
 * commune and their coordinates: one demand right after its commune is set, or all of them after an import of the
 * arrondissements. Only the rows whose arrondissement changes are written.
 */
export const syncDemandArrondissementCodes = async (db: Kysely<DB> = kdb, demandId?: string): Promise<number> => {
  const result = await db
    .updateTable('demands')
    .set((eb) => ({ arrondissement_code: arrondissementCodeOfDemand(eb) }))
    .where((eb) => eb('arrondissement_code', 'is distinct from', arrondissementCodeOfDemand(eb)))
    .where((eb) => (demandId ? eb('id', '=', demandId) : eb.lit(true)))
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
};
