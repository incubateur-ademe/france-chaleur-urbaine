import { beforeEach, describe, expect, it, vi } from 'vitest';

import { kdb, sql } from '@/server/db/kysely';
import { cleanDatabase, seedDemand } from '@/tests/fixtures';

import { type ArrondissementFeature, importArrondissementFeatures } from './arrondissements-municipaux';

const logger = { info: vi.fn() } as any;

const PARIS = { lat: 48.8566, lon: 2.3522 };

/** A square arrondissement of Paris, about 2 km wide, centred on `center`. */
const feature = (code: string, name: string, center: { lat: number; lon: number }): ArrondissementFeature => ({
  geometry: {
    coordinates: [
      [
        [
          [center.lon - 0.01, center.lat - 0.01],
          [center.lon + 0.01, center.lat - 0.01],
          [center.lon + 0.01, center.lat + 0.01],
          [center.lon - 0.01, center.lat + 0.01],
          [center.lon - 0.01, center.lat - 0.01],
        ],
      ],
    ],
    type: 'MultiPolygon',
  },
  properties: { code_insee: code, code_insee_de_la_commune_de_rattach: '75056', nom_officiel: name },
});

const listArrondissements = () =>
  kdb
    .selectFrom('ign_arrondissements_municipaux')
    .select(['insee_arm', 'insee_com', 'nom'])
    .select((eb) => [sql<string>`GeometryType(${eb.ref('geom')})`.as('geometry_type'), sql<number>`ST_SRID(${eb.ref('geom')})`.as('srid')])
    .orderBy('insee_arm')
    .execute();

const getArrondissementCode = async (demandId: string) =>
  (await kdb.selectFrom('demands').select('arrondissement_code').where('id', '=', demandId).executeTakeFirstOrThrow()).arrondissement_code;

describe('importArrondissementFeatures()', () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it('stores the arrondissements in Lambert 93 and attaches the existing demands', async () => {
    const demand = await seedDemand({ commune_code: '75056', legacy: { Latitude: PARIS.lat, Longitude: PARIS.lon } });

    const result = await importArrondissementFeatures([feature('75104', 'Paris 4e Arrondissement', PARIS)], { dryRun: false, logger });

    expect({ arrondissements: await listArrondissements(), demandCode: await getArrondissementCode(demand.id), result }).toStrictEqual({
      arrondissements: [
        { geometry_type: 'MULTIPOLYGON', insee_arm: '75104', insee_com: '75056', nom: 'Paris 4e Arrondissement', srid: 2154 },
      ],
      demandCode: '75104',
      result: { arrondissements: 1, updatedDemands: 1 },
    });
  });

  it('replaces the previous arrondissements and realigns the demands', async () => {
    const demand = await seedDemand({ commune_code: '75056', legacy: { Latitude: PARIS.lat, Longitude: PARIS.lon } });
    await importArrondissementFeatures([feature('75104', 'Paris 4e Arrondissement', PARIS)], { dryRun: false, logger });

    const result = await importArrondissementFeatures([feature('75101', 'Paris 1er Arrondissement', PARIS)], { dryRun: false, logger });

    expect({
      codes: (await listArrondissements()).map((arrondissement) => arrondissement.insee_arm),
      demandCode: await getArrondissementCode(demand.id),
      result,
    }).toStrictEqual({ codes: ['75101'], demandCode: '75101', result: { arrondissements: 1, updatedDemands: 1 } });
  });

  it('writes nothing in dry-run mode', async () => {
    const demand = await seedDemand({ commune_code: '75056', legacy: { Latitude: PARIS.lat, Longitude: PARIS.lon } });

    const result = await importArrondissementFeatures([feature('75104', 'Paris 4e Arrondissement', PARIS)], { dryRun: true, logger });

    expect({ arrondissements: await listArrondissements(), demandCode: await getArrondissementCode(demand.id), result }).toStrictEqual({
      arrondissements: [],
      demandCode: null,
      result: { arrondissements: 1, updatedDemands: 0 },
    });
  });
});
