import { type Expression, type RawBuilder, type SqlBool, sql } from 'kysely';

import { kdb } from '@/server/db/kysely';

import { type NetworkPermission, type Permission, type PermissionType, permissionBoundsKey } from '../types';
import { isNetworkPermissionType } from './helpers';

type PermissionGeomRow = { type: PermissionType; code: string; geom: string };
type TerritoryGeomRow = { type: PermissionType; code: string; label: string; geometry: GeoJSON.Geometry };

// ─── Types ───────────────────────────────────────────────────────────────────

type TerritoryFeatureProperties = {
  type: string;
  code: string;
  label: string;
};

type SectorFeatureProperties = {
  code: string;
  label: string;
};

type SectorNetworkFeatureProperties = {
  type: PermissionType;
  code: string;
};

type BoundingBox = [west: number, south: number, east: number, north: number];

export type PermissionsMapData = {
  highlightReseauxExistants: number[];
  highlightReseauxEnConstruction: number[];
  highlightPdpIdsFcu: number[];
  territories: GeoJSON.FeatureCollection<GeoJSON.Geometry, TerritoryFeatureProperties>;
  /** Communes and municipal arrondissements the network permissions are restricted to. */
  sectors: GeoJSON.FeatureCollection<GeoJSON.Geometry, SectorFeatureProperties>;
  /** The part of each restricted network lying inside its sector: the only part of it to highlight. */
  sectorNetworks: GeoJSON.FeatureCollection<GeoJSON.Geometry, SectorNetworkFeatureProperties>;
  bounds: BoundingBox | null;
  perPermissionBounds: Record<string, BoundingBox>;
};

// ─── Main orchestrator ──────────────────────────────────────────────────────

/**
 * Returns all data needed to render the permissions map in a single call.
 */
export const getPermissionsMapData = async (permissions: Permission[]): Promise<PermissionsMapData> => {
  const networkPerms = permissions.filter((p): p is NetworkPermission => isNetworkPermissionType(p.type));

  // a network restricted to a sector is not highlighted as a whole: only its part inside the sector is (`sectorNetworks`)
  const wholeNetworkPerms = networkPerms.filter((p) => !p.territory_codes);
  const existingIds = wholeNetworkPerms.filter((p) => p.type === 'reseau_de_chaleur').map((p) => Number(p.resource_id));
  const constructionIds = wholeNetworkPerms.filter((p) => p.type === 'reseau_en_construction').map((p) => Number(p.resource_id));

  const pdpPromise =
    existingIds.length > 0 || constructionIds.length > 0
      ? kdb
          .selectFrom('zone_de_developpement_prioritaire')
          .select('id_fcu')
          .where((eb) => {
            const conditions: Expression<SqlBool>[] = [];
            if (existingIds.length > 0) {
              conditions.push(eb('reseau_de_chaleur_ids', '&&', sql<number[]>`ARRAY[${sql.join(existingIds.map(sql.lit))}]::int[]`));
            }
            if (constructionIds.length > 0) {
              conditions.push(
                eb('reseau_en_construction_ids', '&&', sql<number[]>`ARRAY[${sql.join(constructionIds.map(sql.lit))}]::int[]`)
              );
            }
            return eb.or(conditions);
          })
          .execute()
          .then((rows) => rows.map((r) => r.id_fcu))
      : Promise.resolve([] as number[]);

  // a permission on a heat network covers its extensions: no permission of their own, but part of the perimeter
  const extensionsPromise =
    existingIds.length > 0
      ? kdb
          .selectFrom('zones_et_reseaux_en_construction')
          .select('id_fcu')
          .where('reseau_de_chaleur_id', 'in', existingIds)
          .execute()
          .then((rows) => rows.map((row) => row.id_fcu))
      : Promise.resolve([]);

  const [territories, sectors, sectorNetworks, boundsData, pdpIds, extensionIds] = await Promise.all([
    getTerritoryGeometries(permissions),
    getSectorGeometries(networkPerms),
    getSectorNetworkGeometries(networkPerms),
    getBoundsData(permissions),
    pdpPromise,
    extensionsPromise,
  ]);

  return {
    bounds: boundsData.bounds,
    highlightPdpIdsFcu: pdpIds,
    highlightReseauxEnConstruction: [...constructionIds, ...extensionIds],
    highlightReseauxExistants: existingIds,
    perPermissionBounds: boundsData.perPermissionBounds,
    sectorNetworks,
    sectors,
    territories,
  };
};

// ─── Sectors of the restricted network permissions ──────────────────────────

/**
 * Outlines of the communes and municipal arrondissements that restrict network permissions (`territory_codes`): both
 * share one INSEE code space, so each code is looked for in the two tables.
 */
const getSectorGeometries = async (
  networkPermissions: NetworkPermission[]
): Promise<GeoJSON.FeatureCollection<GeoJSON.Geometry, SectorFeatureProperties>> => {
  const codes = [...new Set(networkPermissions.flatMap((permission) => permission.territory_codes ?? []))];
  if (codes.length === 0) {
    return { features: [], type: 'FeatureCollection' };
  }
  const outline = (geom: Expression<string | null>) =>
    sql<GeoJSON.Geometry>`ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(${geom}, 4326), 0.0001))::json`;
  const [communes, arrondissements] = await Promise.all([
    kdb
      .selectFrom('ign_communes')
      .select((eb) => ['insee_com as code', 'nom as label', outline(eb.ref('geom')).as('geometry')])
      .where('insee_com', 'in', codes)
      .where('geom', 'is not', null)
      .execute(),
    kdb
      .selectFrom('ign_arrondissements_municipaux')
      .select((eb) => ['insee_arm as code', 'nom as label', outline(eb.ref('geom')).as('geometry')])
      .where('insee_arm', 'in', codes)
      .execute(),
  ]);
  return {
    features: [...communes, ...arrondissements].map(({ geometry, code, label }) => ({
      geometry,
      properties: { code: code ?? '', label: label ?? '' },
      type: 'Feature' as const,
    })),
    type: 'FeatureCollection',
  };
};

/**
 * For each network permission restricted to a sector, the part of the network — and, for a heat network, of its
 * extensions under construction — lying inside that sector. Clipped by PostGIS: a map style can only keep or drop a
 * whole feature.
 */
const getSectorNetworkGeometries = async (
  networkPermissions: NetworkPermission[]
): Promise<GeoJSON.FeatureCollection<GeoJSON.Geometry, SectorNetworkFeatureProperties>> => {
  const features = await Promise.all(
    networkPermissions.map(async (permission) => {
      const codes = permission.territory_codes;
      if (!codes) {
        return [];
      }
      const id = Number(permission.resource_id);
      const sector = sql<string>`(${kdb
        .selectFrom(
          kdb
            .selectFrom('ign_communes')
            .select((eb) => eb.ref('geom').$castTo<string | null>().as('geom'))
            .where('insee_com', 'in', codes)
            .unionAll(
              kdb
                .selectFrom('ign_arrondissements_municipaux')
                .select((eb) => eb.ref('geom').$castTo<string | null>().as('geom'))
                .where('insee_arm', 'in', codes)
            )
            .as('territory')
        )
        .select((eb) => sql<string>`ST_Union(${eb.ref('territory.geom')})`.as('geom'))})`;
      const insideSector = (geom: Expression<string | null>) =>
        sql<GeoJSON.Geometry>`ST_AsGeoJSON(ST_Transform(ST_Intersection(${geom}, ${sector}), 4326), 5)::json`;
      const crossesSector = (geom: Expression<string | null>) => sql<SqlBool>`ST_Intersects(${geom}, ${sector})`;

      const constructionParts = kdb
        .selectFrom('zones_et_reseaux_en_construction')
        .select((eb) => insideSector(eb.ref('geom')).as('geometry'))
        .where((eb) => crossesSector(eb.ref('geom')));
      const parts =
        permission.type === 'reseau_de_chaleur'
          ? await Promise.all([
              kdb
                .selectFrom('reseaux_de_chaleur')
                .select((eb) => insideSector(eb.ref('geom')).as('geometry'))
                .where('id_fcu', '=', id)
                .where((eb) => crossesSector(eb.ref('geom')))
                .execute(),
              constructionParts.where('reseau_de_chaleur_id', '=', id).execute(),
            ])
          : [await constructionParts.where('id_fcu', '=', id).execute()];

      return parts.flat().map(({ geometry }) => ({
        geometry,
        properties: { code: permission.resource_id, type: permission.type },
        type: 'Feature' as const,
      }));
    })
  );
  return { features: features.flat(), type: 'FeatureCollection' };
};

// ─── Territory geometries (single UNION ALL query) ──────────────────────────

/**
 * Returns territory geometries as a GeoJSON FeatureCollection.
 * Uses a single SQL query with UNION ALL across all territory types.
 * EPCI/EPT geometries are derived via ST_Union of member communes.
 */
const getTerritoryGeometries = async (
  permissions: Permission[]
): Promise<GeoJSON.FeatureCollection<GeoJSON.Geometry, TerritoryFeatureProperties>> => {
  const territoryPerms = permissions.filter((p) => !isNetworkPermissionType(p.type));
  if (territoryPerms.length === 0) {
    return { features: [], type: 'FeatureCollection' };
  }

  const communeCodes = territoryPerms.filter((p) => p.type === 'commune').map((p) => p.resource_id!);
  const deptCodes = territoryPerms.filter((p) => p.type === 'departement').map((p) => p.resource_id!);
  const regionCodes = territoryPerms.filter((p) => p.type === 'region').map((p) => p.resource_id!);
  const epciCodes = territoryPerms.filter((p) => p.type === 'epci').map((p) => p.resource_id!);
  const eptCodes = territoryPerms.filter((p) => p.type === 'ept').map((p) => p.resource_id!);
  const customTerritoryIds = territoryPerms.filter((p) => p.type === 'custom_territory').map((p) => p.resource_id);

  // Build UNION ALL parts — only include types that have permissions
  const parts: RawBuilder<TerritoryGeomRow>[] = [];

  if (communeCodes.length > 0) {
    parts.push(
      sql<TerritoryGeomRow>`${kdb
        .selectFrom('ign_communes')
        .select((eb) => [
          sql.lit<PermissionType>('commune').as('type'),
          eb.ref('insee_com').as('code'),
          eb.ref('nom').as('label'),
          sql<GeoJSON.Geometry>`ST_AsGeoJSON(ST_Simplify(ST_Transform(${eb.ref('geom')}, 4326), 0.0005))::json`.as('geometry'),
        ])
        .where('insee_com', 'in', communeCodes)
        .where('geom', 'is not', null)}`
    );
  }

  if (deptCodes.length > 0) {
    parts.push(
      sql<TerritoryGeomRow>`${kdb
        .selectFrom('ign_departements')
        .select((eb) => [
          sql.lit<PermissionType>('departement').as('type'),
          eb.ref('insee_dep').as('code'),
          eb.ref('nom').as('label'),
          sql<GeoJSON.Geometry>`ST_AsGeoJSON(ST_Simplify(ST_Transform(${eb.ref('geom')}, 4326), 0.001))::json`.as('geometry'),
        ])
        .where('insee_dep', 'in', deptCodes)
        .where('geom', 'is not', null)}`
    );
  }

  if (regionCodes.length > 0) {
    parts.push(
      sql<TerritoryGeomRow>`${kdb
        .selectFrom('ign_regions')
        .select((eb) => [
          sql.lit<PermissionType>('region').as('type'),
          eb.ref('insee_reg').as('code'),
          eb.ref('nom').as('label'),
          sql<GeoJSON.Geometry>`ST_AsGeoJSON(ST_Simplify(ST_Transform(${eb.ref('geom')}, 4326), 0.002))::json`.as('geometry'),
        ])
        .where('insee_reg', 'in', regionCodes)
        .where('geom', 'is not', null)}`
    );
  }

  if (epciCodes.length > 0) {
    parts.push(sql<TerritoryGeomRow>`
      SELECT ${sql.lit<PermissionType>('epci')} AS type, e.code, e.nom AS label,
        ST_AsGeoJSON(ST_Simplify(ST_Transform(ST_Union(c.geom), 4326), 0.001))::json AS geometry
      FROM epci e
      CROSS JOIN LATERAL jsonb_array_elements(e.membres) AS m
      JOIN ign_communes c ON c.insee_com = m->>'code'
      WHERE e.code IN (${sql.join(epciCodes.map(sql.lit))})
      GROUP BY e.code, e.nom
    `);
  }

  if (eptCodes.length > 0) {
    parts.push(sql<TerritoryGeomRow>`
      SELECT ${sql.lit<PermissionType>('ept')} AS type, e.code, e.nom AS label,
        ST_AsGeoJSON(ST_Simplify(ST_Transform(ST_Union(c.geom), 4326), 0.001))::json AS geometry
      FROM ept e
      CROSS JOIN LATERAL jsonb_array_elements(e.membres) AS m
      JOIN ign_communes c ON c.insee_com = m->>'code'
      WHERE e.code IN (${sql.join(eptCodes.map(sql.lit))})
      GROUP BY e.code, e.nom
    `);
  }

  if (customTerritoryIds.length > 0) {
    parts.push(sql<TerritoryGeomRow>`
      SELECT ${sql.lit<PermissionType>('custom_territory')} AS type, t.id::text AS code, t.name AS label,
        ST_AsGeoJSON(ST_Simplify(ST_Transform(ST_Union(c.geom), 4326), 0.001))::json AS geometry
      FROM custom_territories t
      JOIN ign_communes c ON c.insee_com = ANY(t.commune_codes)
      WHERE t.id IN (${sql.join(customTerritoryIds)})
      GROUP BY t.id, t.name
    `);
  }

  if (parts.length === 0) {
    return { features: [], type: 'FeatureCollection' };
  }

  const query = sql<TerritoryGeomRow>`${sql.join(parts, sql` UNION ALL `)}`;

  const result = await query.execute(kdb);

  const features = result.rows
    .filter((row) => row.geometry)
    .map((row) => ({
      geometry: row.geometry,
      properties: { code: row.code, label: row.label, type: row.type },
      type: 'Feature' as const,
    }));

  return { features, type: 'FeatureCollection' };
};

// ─── Per-permission geometry parts (single source of truth) ─────────────────

/**
 * Builds one SELECT per permission type, each returning `(type, code, geom)`.
 * Reused both for global bounds aggregation and per-permission bounds.
 *
 * Simple parts use the Kysely query builder for column-level type checking.
 * `epci` / `ept` fall back to typed raw SQL because PG's `LATERAL jsonb_array_elements`
 * has no ergonomic Kysely equivalent.
 */
const buildPermissionGeomParts = (permissions: Permission[]): RawBuilder<PermissionGeomRow>[] => {
  const territoryPerms = permissions.filter((p) => !isNetworkPermissionType(p.type));
  const networkPerms = permissions.filter((p): p is NetworkPermission => isNetworkPermissionType(p.type));

  const communeCodes = territoryPerms.filter((p) => p.type === 'commune').map((p) => p.resource_id!);
  const deptCodes = territoryPerms.filter((p) => p.type === 'departement').map((p) => p.resource_id!);
  const regionCodes = territoryPerms.filter((p) => p.type === 'region').map((p) => p.resource_id!);
  const epciCodes = territoryPerms.filter((p) => p.type === 'epci').map((p) => p.resource_id!);
  const eptCodes = territoryPerms.filter((p) => p.type === 'ept').map((p) => p.resource_id!);
  const customTerritoryIds = territoryPerms.filter((p) => p.type === 'custom_territory').map((p) => p.resource_id);
  // a network permission restricted to a sector is framed on that sector, not on the whole network
  const unrestrictedNetworkPerms = networkPerms.filter((p) => !p.territory_codes);
  const reseauxExistantsIds = unrestrictedNetworkPerms.filter((p) => p.type === 'reseau_de_chaleur').map((p) => Number(p.resource_id));
  const reseauxEnConstructionIds = unrestrictedNetworkPerms
    .filter((p) => p.type === 'reseau_en_construction')
    .map((p) => Number(p.resource_id));

  const parts: RawBuilder<PermissionGeomRow>[] = [];

  for (const permission of networkPerms) {
    if (!permission.territory_codes) {
      continue;
    }
    const type = sql.lit<PermissionType>(permission.type).as('type');
    const code = sql<string>`${permission.resource_id}::text`.as('code');
    parts.push(
      sql<PermissionGeomRow>`${kdb
        .selectFrom('ign_communes')
        .select((eb) => [type, code, sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom')])
        .where('insee_com', 'in', permission.territory_codes)
        .where('geom', 'is not', null)}`,
      sql<PermissionGeomRow>`${kdb
        .selectFrom('ign_arrondissements_municipaux')
        .select((eb) => [type, code, sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom')])
        .where('insee_arm', 'in', permission.territory_codes)}`
    );
  }

  if (communeCodes.length > 0) {
    parts.push(
      sql<PermissionGeomRow>`${kdb
        .selectFrom('ign_communes')
        .select((eb) => [
          sql.lit<PermissionType>('commune').as('type'),
          eb.ref('insee_com').as('code'),
          sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom'),
        ])
        .where('insee_com', 'in', communeCodes)
        .where('geom', 'is not', null)}`
    );
  }
  if (deptCodes.length > 0) {
    parts.push(
      sql<PermissionGeomRow>`${kdb
        .selectFrom('ign_departements')
        .select((eb) => [
          sql.lit<PermissionType>('departement').as('type'),
          eb.ref('insee_dep').as('code'),
          sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom'),
        ])
        .where('insee_dep', 'in', deptCodes)
        .where('geom', 'is not', null)}`
    );
  }
  if (regionCodes.length > 0) {
    parts.push(
      sql<PermissionGeomRow>`${kdb
        .selectFrom('ign_regions')
        .select((eb) => [
          sql.lit<PermissionType>('region').as('type'),
          eb.ref('insee_reg').as('code'),
          sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom'),
        ])
        .where('insee_reg', 'in', regionCodes)
        .where('geom', 'is not', null)}`
    );
  }
  if (epciCodes.length > 0) {
    parts.push(sql<PermissionGeomRow>`
      SELECT ${sql.lit<PermissionType>('epci')} AS type, e.code AS code, ST_Transform(c.geom, 4326) AS geom
      FROM epci e
      CROSS JOIN LATERAL jsonb_array_elements(e.membres) AS m
      JOIN ign_communes c ON c.insee_com = m->>'code'
      WHERE e.code IN (${sql.join(epciCodes.map(sql.lit))})
    `);
  }
  if (eptCodes.length > 0) {
    parts.push(sql<PermissionGeomRow>`
      SELECT ${sql.lit<PermissionType>('ept')} AS type, e.code AS code, ST_Transform(c.geom, 4326) AS geom
      FROM ept e
      CROSS JOIN LATERAL jsonb_array_elements(e.membres) AS m
      JOIN ign_communes c ON c.insee_com = m->>'code'
      WHERE e.code IN (${sql.join(eptCodes.map(sql.lit))})
    `);
  }
  if (customTerritoryIds.length > 0) {
    parts.push(sql<PermissionGeomRow>`
      SELECT ${sql.lit<PermissionType>('custom_territory')} AS type, t.id::text AS code, ST_Transform(c.geom, 4326) AS geom
      FROM custom_territories t
      JOIN ign_communes c ON c.insee_com = ANY(t.commune_codes)
      WHERE t.id IN (${sql.join(customTerritoryIds)})
    `);
  }
  if (reseauxExistantsIds.length > 0) {
    parts.push(
      sql<PermissionGeomRow>`${kdb
        .selectFrom('reseaux_de_chaleur')
        .select((eb) => [
          sql.lit<PermissionType>('reseau_de_chaleur').as('type'),
          sql<string>`${eb.ref('id_fcu')}::text`.as('code'),
          sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom'),
        ])
        .where('id_fcu', 'in', reseauxExistantsIds)
        .where('geom', 'is not', null)}`
    );
  }
  if (reseauxEnConstructionIds.length > 0) {
    parts.push(
      sql<PermissionGeomRow>`${kdb
        .selectFrom('zones_et_reseaux_en_construction')
        .select((eb) => [
          sql.lit<PermissionType>('reseau_en_construction').as('type'),
          sql<string>`${eb.ref('id_fcu')}::text`.as('code'),
          sql<string>`ST_Transform(${eb.ref('geom')}, 4326)`.as('geom'),
        ])
        .where('id_fcu', 'in', reseauxEnConstructionIds)
        .where('geom', 'is not', null)}`
    );
  }

  return parts;
};

// ─── Global + per-permission bounds (single SQL query, two results) ─────────

/**
 * Computes in one query:
 *  - the per-permission bounds (keyed by `${type}:${resource_id}`)
 *  - the global bounds encompassing all permissions
 *
 * Uses a CTE over the shared `buildPermissionGeomParts`.
 */
const getBoundsData = async (
  permissions: Permission[]
): Promise<{ bounds: BoundingBox | null; perPermissionBounds: Record<string, BoundingBox> }> => {
  const parts = buildPermissionGeomParts(permissions);
  if (parts.length === 0) {
    return { bounds: null, perPermissionBounds: {} };
  }

  const result = await sql<{
    type: PermissionType | null;
    code: string | null;
    west: number;
    south: number;
    east: number;
    north: number;
  }>`
    WITH geoms AS (${sql.join(parts, sql` UNION ALL `)})
    SELECT type, code,
      ST_XMin(ST_Extent(geom)) AS west,
      ST_YMin(ST_Extent(geom)) AS south,
      ST_XMax(ST_Extent(geom)) AS east,
      ST_YMax(ST_Extent(geom)) AS north
    FROM geoms
    GROUP BY GROUPING SETS ((type, code), ())
  `.execute(kdb);

  let bounds: BoundingBox | null = null;
  const perPermissionBounds: Record<string, BoundingBox> = {};
  for (const row of result.rows) {
    if (row.west === null) {
      continue;
    }
    const bbox: BoundingBox = [row.west, row.south, row.east, row.north];
    if (row.type === null) {
      bounds = bbox;
    } else if (row.code !== null) {
      perPermissionBounds[permissionBoundsKey(row.type, row.code)] = bbox;
    }
  }
  return { bounds, perPermissionBounds };
};
