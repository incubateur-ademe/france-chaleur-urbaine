import { kdb, sql } from '@/server/db/kysely';

import { customTerritoryPermissionType, type Permission } from '../types';

/**
 * Territory permissions that contain at least one of the given communes: the communes themselves, their EPCI, EPT,
 * département and région, and the custom territories holding one of them. An account with one of these permissions
 * sees the demands located in the part of its territory these communes cover.
 */
export const getTerritoryPermissionsCoveringCommunes = async (communeCodes: string[]): Promise<Permission[]> => {
  if (communeCodes.length === 0) {
    return [];
  }
  const [communes, epts, customTerritories] = await Promise.all([
    kdb
      .selectFrom('ign_communes')
      .select(['insee_com', 'insee_dep', 'insee_reg', 'siren_epci'])
      .where('insee_com', 'in', communeCodes)
      .execute(),
    kdb
      .selectFrom('ept')
      .select('code')
      .where((eb) => eb.or(communeCodes.map((code) => sql<boolean>`${eb.ref('membres')} @> ${JSON.stringify([{ code }])}::jsonb`)))
      .execute(),
    kdb.selectFrom('custom_territories').select('id').where('commune_codes', '&&', sql<string[]>`${communeCodes}::text[]`).execute(),
  ]);

  const unique = (values: (string | null)[]) => [...new Set(values.filter((value) => value !== null))];
  return [
    ...unique(communes.map((commune) => commune.insee_com)).map((code) => ({ resource_id: code, type: 'commune' as const })),
    // the Grand Paris communes carry `EPCI/EPT` in `siren_epci`
    ...unique(communes.flatMap((commune) => commune.siren_epci?.split('/') ?? [])).map((code) => ({
      resource_id: code,
      type: 'epci' as const,
    })),
    ...epts.map(({ code }) => ({ resource_id: code, type: 'ept' as const })),
    ...unique(communes.map((commune) => commune.insee_dep)).map((code) => ({ resource_id: code, type: 'departement' as const })),
    ...unique(communes.map((commune) => commune.insee_reg)).map((code) => ({ resource_id: code, type: 'region' as const })),
    ...customTerritories.map(({ id }) => ({ resource_id: id, type: customTerritoryPermissionType })),
  ];
};
