import { beforeEach, describe, expect, it, vi } from 'vitest';

import { remindPeopleInCharge } from '@/modules/demand-contact-check/server/gestionnaire-and-ccrt-reminder';
import { buildDemandQuery } from '@/modules/demands/server/helpers';
import { notifyGestionnairesOfNewDemands } from '@/modules/demands/server/manager-notifications';
import { sendEmailTemplate } from '@/modules/email';
import { kdb, sql } from '@/server/db/kysely';
import {
  cleanDatabase,
  createPolygonGeometry,
  seedArrondissementMunicipal,
  seedCommune,
  seedDemand,
  seedProEligibilityTestsAddress,
  seedReseauDeChaleur,
  seedTableUser,
} from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller } from '@/tests/trpc-helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { zPermissionInput } from '../types';
import { buildDemandForAccessQuery, getUsersWithAccessToDemand } from './demand-access';
import { getPermissionsMapData } from './map-data';
import { getUserPermissions, setUserPermissions } from './service';

vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }) }));

const NETWORK_ID = 21;
const OTHER_NETWORK_ID = 22;

// one account on the whole network, two accounts each restricted to a sector of it
const referent = { email: 'referent@test.local', id: uuid(1), role: 'gestionnaire' as const };
const northSales = { email: 'nord@test.local', id: uuid(2), role: 'gestionnaire' as const };
const southSales = { email: 'sud@test.local', id: uuid(3), role: 'gestionnaire' as const };
const admin = { email: 'admin@test.local', id: uuid(4), role: 'admin' as const };

const demandIds = {
  aubervilliers: uuid(13),
  otherNetworkParis10: uuid(15),
  outOfSectors: uuid(14),
  paris10: uuid(11),
  paris15: uuid(12),
};

const seedNetworkDemand = async (id: string, commune_code: string, arrondissement_code: string | null, network_id = NETWORK_ID) => {
  await seedDemand({ arrondissement_code, commune_code, id, network_id, network_type: 'reseau_de_chaleur' });
  await seedProEligibilityTestsAddress({ demand_id: id, source_address: 'x' });
};

beforeEach(async () => {
  await cleanDatabase();
  vi.clearAllMocks();
  await seedTableUser(
    [referent, northSales, southSales, admin].map((user) => ({
      ...user,
      preferences: JSON.stringify({ notifications: { new_demands: 'daily', pending_demands_reminder: true } }),
    }))
  );
  await Promise.all([
    seedReseauDeChaleur({ id_fcu: NETWORK_ID, ouvert_aux_raccordements: true }),
    seedReseauDeChaleur({ id_fcu: OTHER_NETWORK_ID, ouvert_aux_raccordements: true }),
  ]);
  await setUserPermissions(referent.id, [{ resource_id: String(NETWORK_ID), type: 'reseau_de_chaleur' }], admin.id);
  await setUserPermissions(
    northSales.id,
    [{ resource_id: String(NETWORK_ID), territory_codes: ['75110', '93001'], type: 'reseau_de_chaleur' }],
    admin.id
  );
  await setUserPermissions(
    southSales.id,
    [{ resource_id: String(NETWORK_ID), territory_codes: ['75115'], type: 'reseau_de_chaleur' }],
    admin.id
  );
  await Promise.all([
    seedNetworkDemand(demandIds.paris10, '75056', '75110'),
    seedNetworkDemand(demandIds.paris15, '75056', '75115'),
    seedNetworkDemand(demandIds.aubervilliers, '93001', null),
    seedNetworkDemand(demandIds.outOfSectors, '94067', null),
    seedNetworkDemand(demandIds.otherNetworkParis10, '75056', '75110', OTHER_NETWORK_ID),
  ]);
});

const sortedIds = (ids: string[]) => [...ids].sort();

describe('network permission restricted to territories', () => {
  it('stores the restriction, and only on the permissions that have one', async () => {
    expect([await getUserPermissions(referent.id), await getUserPermissions(northSales.id)]).toStrictEqual([
      [{ resource_id: String(NETWORK_ID), type: 'reseau_de_chaleur' }],
      [{ resource_id: String(NETWORK_ID), territory_codes: ['75110', '93001'], type: 'reseau_de_chaleur' }],
    ]);
  });

  it('refuses a restriction on anything but a network permission, or an empty one', () => {
    expect(
      [
        [{ resource_id: '75056', territory_codes: ['75110'], type: 'commune' }],
        [{ resource_id: String(NETWORK_ID), territory_codes: [], type: 'reseau_de_chaleur' }],
        [{ resource_id: String(NETWORK_ID), territory_codes: ['Paris 10e'], type: 'reseau_de_chaleur' }],
        [{ resource_id: String(NETWORK_ID), territory_codes: ['75110'], type: 'reseau_de_chaleur' }],
      ].map((permissions) => zPermissionInput.safeParse(permissions).success)
    ).toStrictEqual([false, false, false, true]);
  });

  it('lists to each account the demands of the network lying in its sector, all of them processable', async () => {
    const list = async (user: typeof referent) =>
      (await createTestCaller(user).demands.gestionnaire.list()).map(({ id, is_responsible }) => ({ id, is_responsible }));
    const processable = (ids: string[]) => sortedIds(ids).map((id) => ({ id, is_responsible: true }));
    const byId = (demands: { id: string }[]) => [...demands].sort((a, b) => a.id.localeCompare(b.id));

    expect({
      north: byId(await list(northSales)),
      referent: byId(await list(referent)),
      south: byId(await list(southSales)),
    }).toStrictEqual({
      north: processable([demandIds.paris10, demandIds.aubervilliers]),
      referent: processable([demandIds.paris10, demandIds.paris15, demandIds.aubervilliers, demandIds.outOfSectors]),
      south: processable([demandIds.paris15]),
    });
  });

  it('lets an account process a demand of its sector only', async () => {
    const update = (user: typeof referent) =>
      createTestCaller(user).demands.gestionnaire.update({
        demandId: demandIds.paris10,
        values: { comment_gestionnaire: 'Vu', Status: DEMANDE_STATUS.TO_PROCESS },
      });

    await expect(update(southSales)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(update(northSales)).resolves.toMatchObject({ id: demandIds.paris10 });
  });

  it('counts and names, on each demand, the accounts whose sector covers it', async () => {
    const demands = await buildDemandQuery().execute();
    const counts = Object.fromEntries(demands.map((demand) => [demand.id, demand.access_counts?.gestionnaire ?? 0]));
    const holders = async (demandId: string) => {
      const demand = await buildDemandForAccessQuery(demandId).executeTakeFirstOrThrow();
      return (await getUsersWithAccessToDemand(demand, 'heatNetwork')).map((user) => user.email);
    };

    expect({
      counts,
      holders: { outOfSectors: await holders(demandIds.outOfSectors), paris10: await holders(demandIds.paris10) },
    }).toStrictEqual({
      counts: {
        [demandIds.aubervilliers]: 2,
        [demandIds.otherNetworkParis10]: 0,
        [demandIds.outOfSectors]: 1,
        [demandIds.paris10]: 2,
        [demandIds.paris15]: 2,
      },
      holders: { outOfSectors: [referent.email], paris10: [northSales.email, referent.email] },
    });
  });

  it('notifies each account of the new demands of its sector only', async () => {
    await notifyGestionnairesOfNewDemands();

    const demandCountByAccount = Object.fromEntries(
      vi.mocked(sendEmailTemplate).mock.calls.map((call) => [(call[1] as { id: string }).id, (call[2] as { nbDemands: number }).nbDemands])
    );
    expect(demandCountByAccount).toStrictEqual({ [northSales.id]: 2, [referent.id]: 4, [southSales.id]: 1 });
  });

  it('reminds of a requester left without contact the accounts whose sector covers the demand', async () => {
    await remindPeopleInCharge({ id: demandIds.paris15, kind: 'demand' });

    expect(sortedIds(vi.mocked(sendEmailTemplate).mock.calls.map((call) => (call[1] as { id: string }).id))).toStrictEqual(
      sortedIds([referent.id, southSales.id])
    );
  });

  it('gives the map the outline of the sector and the part of the network inside it, and frames the permission on it', async () => {
    // two squares of about 2 km: the 10e arrondissement and Aubervilliers
    await Promise.all([
      seedArrondissementMunicipal({
        geom: sql`ST_Multi(${createPolygonGeometry(2.36, 48.87, 1110)})`,
        insee_arm: '75110',
        insee_com: '75056',
        nom: 'Paris 10e Arrondissement',
      }),
      seedCommune({ geom: createPolygonGeometry(2.39, 48.91, 1110), insee_com: '93001', nom: 'Aubervilliers' }),
      // a pipe from the west of Paris to the centre of the 10e: only its last third lies in the sector
      kdb
        .updateTable('reseaux_de_chaleur')
        .set({ geom: sql`ST_Multi(ST_Transform(ST_MakeLine(ST_Point(2.33, 48.87, 4326), ST_Point(2.36, 48.87, 4326)), 2154))` })
        .where('id_fcu', '=', NETWORK_ID)
        .execute(),
    ]);

    const [mapData, referentMapData] = await Promise.all([
      getPermissionsMapData(await getUserPermissions(northSales.id)),
      getPermissionsMapData(await getUserPermissions(referent.id)),
    ]);

    const rounded = (bounds?: number[] | null) => bounds?.map((coordinate) => Math.round(coordinate * 1000) / 1000);
    expect({
      bounds: rounded(mapData.bounds),
      highlightedNetworks: { referent: referentMapData.highlightReseauxExistants, sector: mapData.highlightReseauxExistants },
      networkInSector: mapData.sectorNetworks.features.map(({ geometry, properties }) => ({
        ...properties,
        longitudes: geometry.type === 'LineString' ? rounded(geometry.coordinates.map(([longitude]) => longitude)) : geometry.type,
      })),
      networkInSectorOfReferent: referentMapData.sectorNetworks.features,
      permissionBounds: rounded(mapData.perPermissionBounds[`reseau_de_chaleur:${NETWORK_ID}`]),
      sectors: mapData.sectors.features.map(({ geometry, properties }) => ({ ...properties, geometry: geometry.type })),
    }).toStrictEqual({
      bounds: [2.35, 48.86, 2.4, 48.92],
      // the whole network is highlighted for the account without restriction only
      highlightedNetworks: { referent: [NETWORK_ID], sector: [] },
      networkInSector: [{ code: String(NETWORK_ID), longitudes: [2.35, 2.36], type: 'reseau_de_chaleur' }],
      networkInSectorOfReferent: [],
      permissionBounds: [2.35, 48.86, 2.4, 48.92],
      sectors: [
        { code: '93001', geometry: 'Polygon', label: 'Aubervilliers' },
        { code: '75110', geometry: 'Polygon', label: 'Paris 10e Arrondissement' },
      ],
    });
  });

  it('traces a changed restriction as the permission removed, then added with its new territories', async () => {
    await setUserPermissions(
      southSales.id,
      [{ resource_id: String(NETWORK_ID), territory_codes: ['75115', '75114'], type: 'reseau_de_chaleur' }],
      admin.id
    );

    const event = await kdb
      .selectFrom('events')
      .select('data')
      .where('type', '=', 'user_permissions_updated')
      .where('context_id', '=', southSales.id)
      .orderBy('created_at', 'desc')
      .executeTakeFirstOrThrow();
    expect(event.data).toStrictEqual({
      added: [{ resource_id: String(NETWORK_ID), territory_codes: ['75115', '75114'], type: 'reseau_de_chaleur' }],
      removed: [{ resource_id: String(NETWORK_ID), territory_codes: ['75115'], type: 'reseau_de_chaleur' }],
      user_email: southSales.email,
    });
  });
});
