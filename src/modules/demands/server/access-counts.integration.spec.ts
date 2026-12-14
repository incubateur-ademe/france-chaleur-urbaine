import { beforeEach, describe, expect, it } from 'vitest';

import { buildDemandForAccessQuery, getUsersWithAccessToDemand } from '@/modules/permissions/server/demand-access';
import type { Permission } from '@/modules/permissions/types';
import { kdb } from '@/server/db/kysely';
import {
  cleanDatabase,
  seedProEligibilityTestsAddress,
  seedReseauDeChaleur,
  seedTableUser,
  seedZoneEtReseauEnConstruction,
} from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { type TestCase, testUsers } from '@/tests/trpc-helpers';
import { userRolesWithPermissionsHeatNetwork } from '@/types/enum/UserRole';

import { buildDemandQuery } from './helpers';

const heatOrganizationId = uuid(700);
const constructionOrganizationId = uuid(701);
const customTerritoryId = uuid(702);

// The heat network and the network under construction share no id, and each id is also used as a permission on the
// other type: a permission must only open the demands of its own network type.
const heatNetworkId = 10;
const constructionNetworkId = 20;

const demandIds = { construction: uuid(2), heat: uuid(1), unassigned: uuid(3) };
type DemandKey = keyof typeof demandIds;

const noAccess = { alec: 0, collectivite: 0, gestionnaire: 0 };

const seedDemands = async () => {
  await kdb
    .insertInto('organizations')
    .values([
      { id: heatOrganizationId, name: 'Opérateur chaleur' },
      { id: constructionOrganizationId, name: 'Opérateur construction' },
    ])
    .execute();
  await seedReseauDeChaleur({ id_fcu: heatNetworkId, organization_id: heatOrganizationId, ouvert_aux_raccordements: true });
  await seedZoneEtReseauEnConstruction({
    id_fcu: constructionNetworkId,
    organization_id: constructionOrganizationId,
    ouvert_aux_raccordements: true,
  });
  await kdb
    .insertInto('demands')
    .values([
      {
        commune_code: '75101',
        custom_territory_ids: [customTerritoryId],
        departement_code: '75',
        epci_code: 'EPCI-PARIS',
        ept_code: 'EPT-PARIS',
        id: demandIds.heat,
        legacy_values: JSON.stringify({}),
        network_id: heatNetworkId,
        network_type: 'reseau_de_chaleur',
        region_code: '11',
      },
      {
        commune_code: '69123',
        departement_code: '69',
        epci_code: 'EPCI-LYON',
        id: demandIds.construction,
        legacy_values: JSON.stringify({}),
        network_id: constructionNetworkId,
        network_type: 'reseau_en_construction',
        region_code: '84',
      },
      { commune_code: '69124', departement_code: '69', id: demandIds.unassigned, legacy_values: JSON.stringify({}), region_code: '84' },
    ])
    .execute();
  for (const demandId of Object.values(demandIds)) {
    await seedProEligibilityTestsAddress({ demand_id: demandId, source_address: '10 Rue de Rivoli 75001 Paris' });
  }
};

const grantPermissions = (userId: string, permissions: Permission[]) =>
  kdb
    .insertInto('user_permissions')
    .values(permissions.map((permission) => ({ ...permission, user_id: userId })))
    .execute();

const getAccessCounts = async () => {
  const demands = await buildDemandQuery().execute();
  return Object.fromEntries(Object.entries(demandIds).map(([key, id]) => [key, demands.find((demand) => demand.id === id)?.access_counts]));
};

/** Access counts expected when the listed demands are open to one gestionnaire and the others to nobody. */
const openToOneGestionnaire = (keys: DemandKey[]) =>
  Object.fromEntries(
    Object.keys(demandIds).map((key) => [key, keys.includes(key as DemandKey) ? { ...noAccess, gestionnaire: 1 } : noAccess])
  );

describe('access counts of the demand query', () => {
  beforeEach(async () => {
    await cleanDatabase();
    await seedDemands();
  });

  const permissionCases: TestCase<Permission, DemandKey[]>[] = [
    { expectedOutput: ['heat'], input: { resource_id: String(heatNetworkId), type: 'reseau_de_chaleur' }, label: 'heat network' },
    {
      expectedOutput: [],
      input: { resource_id: String(constructionNetworkId), type: 'reseau_de_chaleur' },
      label: 'heat network with the id of the network under construction',
    },
    {
      expectedOutput: ['construction'],
      input: { resource_id: String(constructionNetworkId), type: 'reseau_en_construction' },
      label: 'network under construction',
    },
    {
      expectedOutput: [],
      input: { resource_id: String(heatNetworkId), type: 'reseau_en_construction' },
      label: 'network under construction with the id of the heat network',
    },
    {
      expectedOutput: ['heat'],
      input: { resource_id: heatOrganizationId, type: 'organization' },
      label: 'organization of the heat network',
    },
    {
      expectedOutput: ['construction'],
      input: { resource_id: constructionOrganizationId, type: 'organization' },
      label: 'organization of the network under construction',
    },
    { expectedOutput: [], input: { resource_id: uuid(799), type: 'organization' }, label: 'organization without network' },
    { expectedOutput: ['heat'], input: { resource_id: '75101', type: 'commune' }, label: 'commune' },
    { expectedOutput: ['unassigned'], input: { resource_id: '69124', type: 'commune' }, label: 'commune of a demand without network' },
    { expectedOutput: ['heat'], input: { resource_id: 'EPCI-PARIS', type: 'epci' }, label: 'EPCI' },
    { expectedOutput: ['heat'], input: { resource_id: 'EPT-PARIS', type: 'ept' }, label: 'EPT' },
    { expectedOutput: ['construction', 'unassigned'], input: { resource_id: '69', type: 'departement' }, label: 'département' },
    { expectedOutput: ['construction', 'unassigned'], input: { resource_id: '84', type: 'region' }, label: 'region' },
    { expectedOutput: [], input: { resource_id: '13', type: 'departement' }, label: 'département without demand' },
    { expectedOutput: ['heat'], input: { resource_id: customTerritoryId, type: 'custom_territory' }, label: 'custom territory' },
    { expectedOutput: [], input: { resource_id: uuid(798), type: 'custom_territory' }, label: 'custom territory without demand' },
    // a territory code must not open a demand through the column of another territory level
    { expectedOutput: [], input: { resource_id: '75', type: 'region' }, label: 'region with the code of a département' },
  ];

  it.each(permissionCases)('counts the holder of a permission on a $label', async ({ input, expectedOutput }) => {
    await seedTableUser([testUsers.gestionnaire]);
    await grantPermissions(testUsers.gestionnaire.id, [input]);

    expect(await getAccessCounts()).toStrictEqual(openToOneGestionnaire(expectedOutput));
  });

  it('counts each role apart', async () => {
    const secondGestionnaire = { id: uuid(110), role: 'gestionnaire' as const };
    const users = [testUsers.alec, testUsers.collectivite, testUsers.gestionnaire, secondGestionnaire];
    await seedTableUser(users);
    for (const user of users) {
      await grantPermissions(user.id, [{ resource_id: '75', type: 'departement' }]);
    }

    expect(await getAccessCounts()).toStrictEqual({
      construction: noAccess,
      heat: { alec: 1, collectivite: 1, gestionnaire: 2 },
      unassigned: noAccess,
    });
  });

  it('leaves out inactive accounts and the roles that do not handle connection demands', async () => {
    const inactiveGestionnaire = { active: false, id: uuid(111), role: 'gestionnaire' as const };
    const users = [testUsers.admin, testUsers.ccrt, testUsers.professionnel, testUsers.particulier, inactiveGestionnaire];
    await seedTableUser(users);
    for (const user of users) {
      await grantPermissions(user.id, [{ resource_id: '75', type: 'departement' }]);
    }

    expect(await getAccessCounts()).toStrictEqual({ construction: noAccess, heat: noAccess, unassigned: noAccess });
  });

  it('counts an account once when several of its permissions open the same demand', async () => {
    await seedTableUser([testUsers.gestionnaire]);
    await grantPermissions(testUsers.gestionnaire.id, [
      { resource_id: String(heatNetworkId), type: 'reseau_de_chaleur' },
      { resource_id: heatOrganizationId, type: 'organization' },
      { resource_id: '75101', type: 'commune' },
      { resource_id: '75', type: 'departement' },
      { resource_id: customTerritoryId, type: 'custom_territory' },
    ]);

    expect(await getAccessCounts()).toStrictEqual(openToOneGestionnaire(['heat']));
  });

  it('matches the list of access holders of each demand', async () => {
    const secondCollectivite = { id: uuid(112), role: 'collectivite' as const };
    await seedTableUser([testUsers.alec, testUsers.collectivite, testUsers.gestionnaire, secondCollectivite]);
    await grantPermissions(testUsers.gestionnaire.id, [
      { resource_id: String(heatNetworkId), type: 'reseau_de_chaleur' },
      { resource_id: constructionOrganizationId, type: 'organization' },
    ]);
    await grantPermissions(testUsers.collectivite.id, [
      { resource_id: '75101', type: 'commune' },
      { resource_id: '11', type: 'region' },
      { resource_id: '69', type: 'departement' },
    ]);
    await grantPermissions(secondCollectivite.id, [{ resource_id: '84', type: 'region' }]);
    await grantPermissions(testUsers.alec.id, [{ resource_id: customTerritoryId, type: 'custom_territory' }]);

    const holderCounts = Object.fromEntries(
      await Promise.all(
        Object.entries(demandIds).map(async ([key, demandId]) => {
          const demand = await buildDemandForAccessQuery(demandId).executeTakeFirstOrThrow();
          const holders = await getUsersWithAccessToDemand(demand, 'heatNetwork');
          return [
            key,
            Object.fromEntries(
              userRolesWithPermissionsHeatNetwork.map((role) => [role, holders.filter((holder) => holder.role === role).length])
            ),
          ];
        })
      )
    );

    expect(await getAccessCounts()).toStrictEqual(holderCounts);
    expect(holderCounts).toStrictEqual({
      construction: { alec: 0, collectivite: 2, gestionnaire: 1 },
      heat: { alec: 1, collectivite: 1, gestionnaire: 1 },
      unassigned: { alec: 0, collectivite: 2, gestionnaire: 0 },
    });
  });
});
