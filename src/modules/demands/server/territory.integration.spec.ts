import { beforeEach, describe, expect, it } from 'vitest';

import { kdb, sql } from '@/server/db/kysely';
import { cleanDatabase, createPolygonGeometry, seedArrondissementMunicipal, seedCommune, seedDemand } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import type { TestCase } from '@/tests/trpc-helpers';

import { fillDemandTerritoryFromCoords, syncDemandArrondissementCodes } from './territory';

const PARIS = { lat: 48.8566, lon: 2.3522 };

describe('fillDemandTerritoryFromCoords()', () => {
  const MARSEILLE = { lat: 43.2965, lon: 5.3698 };
  const NOWHERE = { lat: 46.0, lon: 3.0 };

  type Coordinates = { lat: number; lon: number };

  /** Moves the demand as an address correction does: the coordinates are stored first, then the territory is filled. */
  const moveDemand = async (demandId: string, { lat, lon }: Coordinates) => {
    await kdb
      .updateTable('demands')
      .set({ legacy_values: sql`legacy_values || ${JSON.stringify({ Latitude: lat, Longitude: lon })}::jsonb` })
      .where('id', '=', demandId)
      .execute();
    await fillDemandTerritoryFromCoords(demandId, lon, lat);
  };

  const getTerritory = (demandId: string) =>
    kdb
      .selectFrom('demands')
      .select(['arrondissement_code', 'commune_code', 'custom_territory_ids', 'departement_code', 'epci_code', 'ept_code', 'region_code'])
      .where('id', '=', demandId)
      .executeTakeFirstOrThrow();

  beforeEach(async () => {
    await cleanDatabase();
    await Promise.all([
      seedCommune({
        geom: createPolygonGeometry(PARIS.lon, PARIS.lat, 5000),
        insee_com: '75056',
        insee_dep: '75',
        insee_reg: '11',
        nom: 'Paris',
        siren_epci: '200054781',
      }),
      seedCommune({
        geom: createPolygonGeometry(MARSEILLE.lon, MARSEILLE.lat, 5000),
        insee_com: '13055',
        insee_dep: '13',
        insee_reg: '93',
        nom: 'Marseille',
        siren_epci: '200054807',
      }),
      seedArrondissementMunicipal({
        geom: sql`ST_Multi(${createPolygonGeometry(PARIS.lon, PARIS.lat, 900)})`,
        insee_arm: '75104',
        insee_com: '75056',
        nom: 'Paris 4e Arrondissement',
      }),
      kdb
        .insertInto('ept')
        .values({ code: 'T1', membres: JSON.stringify([{ code: '75056', nom: 'Paris' }]), nom: 'Paris', type: 'EPT' })
        .execute(),
      kdb
        .insertInto('custom_territories')
        .values({ commune_codes: ['75056'], id: uuid(1), name: 'Paris', recipe: JSON.stringify({ exclude: [], include: [] }) })
        .execute(),
    ]);
  });

  const parisTerritory = {
    arrondissement_code: '75104',
    commune_code: '75056',
    custom_territory_ids: [uuid(1)],
    departement_code: '75',
    epci_code: '200054781',
    ept_code: 'T1',
    region_code: '11',
  };

  const cases: TestCase<Coordinates[], Awaited<ReturnType<typeof getTerritory>>>[] = [
    { expectedOutput: parisTerritory, input: [PARIS], label: 'sets every territory from the coordinates' },
    {
      expectedOutput: {
        arrondissement_code: null,
        commune_code: '13055',
        custom_territory_ids: [],
        departement_code: '13',
        epci_code: '200054807',
        ept_code: null,
        region_code: '93',
      },
      input: [PARIS, MARSEILLE],
      label: 'address corrected to another commune → territories of the new one, the others cleared',
    },
    {
      expectedOutput: {
        arrondissement_code: null,
        commune_code: null,
        custom_territory_ids: [],
        departement_code: null,
        epci_code: null,
        ept_code: null,
        region_code: null,
      },
      input: [PARIS, NOWHERE],
      label: 'address corrected out of every commune → everything cleared',
    },
  ];

  it.each(cases)('$label', async ({ input, expectedOutput }) => {
    const demand = await seedDemand();

    await input.reduce(async (previous, coordinates) => {
      await previous;
      await moveDemand(demand.id, coordinates);
    }, Promise.resolve());

    expect(await getTerritory(demand.id)).toStrictEqual(expectedOutput);
  });
});

describe('syncDemandArrondissementCodes()', () => {
  // two squares of 900 m around these points, 400 m apart
  const WEST = { lat: PARIS.lat, lon: PARIS.lon - 0.01 };
  const EAST = { lat: PARIS.lat, lon: PARIS.lon + 0.01 };
  const BETWEEN_NEARER_EAST = { lat: PARIS.lat, lon: PARIS.lon + 0.001 };

  type Coordinates = { lat: number; lon: number };
  type Input = { communeCode: string; coordinates?: Coordinates; storedCode?: string };

  const seedLocatedDemand = ({ communeCode, coordinates, storedCode }: Input) =>
    seedDemand({
      arrondissement_code: storedCode,
      commune_code: communeCode,
      legacy: coordinates ? { Latitude: coordinates.lat, Longitude: coordinates.lon } : {},
    });

  const getArrondissementCode = async (demandId: string) =>
    (await kdb.selectFrom('demands').select('arrondissement_code').where('id', '=', demandId).executeTakeFirstOrThrow())
      .arrondissement_code;

  beforeEach(async () => {
    await cleanDatabase();
    await Promise.all([
      seedArrondissementMunicipal({
        geom: sql`ST_Multi(${createPolygonGeometry(WEST.lon, WEST.lat, 900)})`,
        insee_arm: '75101',
        insee_com: '75056',
        nom: 'Paris 1er Arrondissement',
      }),
      seedArrondissementMunicipal({
        geom: sql`ST_Multi(${createPolygonGeometry(EAST.lon, EAST.lat, 900)})`,
        insee_arm: '75102',
        insee_com: '75056',
        nom: 'Paris 2e Arrondissement',
      }),
      // same place as the 1er, another commune: the arrondissement is only looked for in the commune of the demand
      seedArrondissementMunicipal({
        geom: sql`ST_Multi(${createPolygonGeometry(WEST.lon, WEST.lat, 900)})`,
        insee_arm: '69381',
        insee_com: '69123',
        nom: 'Lyon 1er Arrondissement',
      }),
    ]);
  });

  const cases: TestCase<Input, string | null>[] = [
    { expectedOutput: '75101', input: { communeCode: '75056', coordinates: WEST }, label: 'address inside an arrondissement → its code' },
    {
      expectedOutput: '75102',
      input: { communeCode: '75056', coordinates: EAST },
      label: 'address inside another arrondissement → its code',
    },
    {
      expectedOutput: '75102',
      input: { communeCode: '75056', coordinates: BETWEEN_NEARER_EAST },
      label: 'address between two arrondissements → the nearest one',
    },
    {
      expectedOutput: '69381',
      input: { communeCode: '69123', coordinates: WEST },
      label: 'same place, arrondissement of the commune of the demand',
    },
    { expectedOutput: null, input: { communeCode: '93001', coordinates: WEST }, label: 'commune without arrondissement → null' },
    { expectedOutput: null, input: { communeCode: '75056' }, label: 'demand without coordinates → null' },
    {
      expectedOutput: null,
      input: { communeCode: '93001', coordinates: WEST, storedCode: '75101' },
      label: 'code left on a demand out of these communes → cleared',
    },
  ];

  it.each(cases)('$label', async ({ input, expectedOutput }) => {
    const demand = await seedLocatedDemand(input);

    await syncDemandArrondissementCodes();

    expect(await getArrondissementCode(demand.id)).toStrictEqual(expectedOutput);
  });

  it('only writes the given demand, then nothing once it is up to date', async () => {
    const [demand, otherDemand] = await Promise.all([
      seedLocatedDemand({ communeCode: '75056', coordinates: WEST }),
      seedLocatedDemand({ communeCode: '75056', coordinates: EAST }),
    ]);

    const updatedCounts = [await syncDemandArrondissementCodes(kdb, demand.id), await syncDemandArrondissementCodes(kdb, demand.id)];

    expect({
      codes: [await getArrondissementCode(demand.id), await getArrondissementCode(otherDemand.id)],
      updatedCounts,
    }).toStrictEqual({ codes: ['75101', null], updatedCounts: [1, 0] });
  });
});
