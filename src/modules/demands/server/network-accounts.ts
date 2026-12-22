import { resolvePermissionsWithLabels } from '@/modules/permissions/server/search';
import { getTerritoryPermissionsCoveringCommunes } from '@/modules/permissions/server/territory-coverage';
import type { Permission, PermissionWithLabel } from '@/modules/permissions/types';
import { type NetworkType, networkEntityToTable } from '@/modules/reseaux/constants';
import { kdb } from '@/server/db/kysely';
import { userRolesWithPermissionsHeatNetwork } from '@/types/enum/UserRole';

type NetworkRef = {
  networkId: number;
  networkType: NetworkType;
};

/** Active accounts of the roles that handle connection demands, each with the permission that opens the network to it. */
const accountsWithPermissionQuery = () =>
  kdb
    .selectFrom('user_permissions as up')
    .innerJoin('users as u', 'u.id', 'up.user_id')
    .leftJoin('email_blocked_contacts as ebc', (join) => join.on((eb) => eb('ebc.email', '=', eb.fn<string>('lower', ['u.email']))))
    .select([
      'u.id',
      'u.email',
      'u.last_connection',
      'ebc.reason_code as email_blocked_reason',
      'up.type',
      'up.resource_id',
      'up.territory_codes',
    ])
    .where('u.active', '=', true)
    .where('u.role', 'in', userRolesWithPermissionsHeatNetwork)
    .orderBy('u.last_connection', (order) => order.desc().nullsLast())
    .orderBy('u.email')
    .orderBy('up.type')
    .orderBy('up.resource_id');

type AccountRow = Awaited<ReturnType<ReturnType<typeof accountsWithPermissionQuery>['execute']>>[number];

const toAccount = ({ id, email, last_connection, email_blocked_reason }: AccountRow) => ({
  email,
  email_blocked_reason,
  id,
  last_connection,
});

const permissionKey = ({ type, resource_id }: Pick<Permission, 'type' | 'resource_id'>) => `${type}:${resource_id}`;

/**
 * Admin: every account that reaches the demands of a network, apart from those of its organization.
 * - `managers` hold a permission on the network itself, whole or restricted to a sector: they process its demands, are
 *   notified of the new ones and reminded.
 * - `territoryAccounts` hold a territory permission covering at least one commune the network serves: they only read
 *   the demands located in their territory. An account already listed among the managers is not repeated.
 */
export const getNetworkAccounts = async (network: NetworkRef) => {
  const networkRow = await kdb
    .selectFrom(networkEntityToTable[network.networkType])
    .select('communes_insee')
    .where('id_fcu', '=', network.networkId)
    .executeTakeFirst();
  const coveringPermissions = await getTerritoryPermissionsCoveringCommunes(networkRow?.communes_insee ?? []);

  const [managerRows, territoryRows] = await Promise.all([
    accountsWithPermissionQuery()
      .where('up.type', '=', network.networkType)
      .where('up.resource_id', '=', String(network.networkId))
      .execute(),
    coveringPermissions.length > 0
      ? accountsWithPermissionQuery()
          .where((eb) =>
            eb.or(
              [...new Set(coveringPermissions.map((permission) => permission.type))].map((type) =>
                eb.and([
                  eb('up.type', '=', type),
                  eb(
                    'up.resource_id',
                    'in',
                    coveringPermissions.filter((permission) => permission.type === type).map((permission) => permission.resource_id)
                  ),
                ])
              )
            )
          )
          .execute()
      : [],
  ]);

  // one label lookup for the sectors of the managers and the territories of the other accounts
  const labelled = await resolvePermissionsWithLabels(
    [...managerRows, ...territoryRows].map(({ type, resource_id, territory_codes }) => ({
      resource_id: resource_id ?? '',
      type,
      ...(territory_codes ? { territory_codes } : {}),
    }))
  );
  const labelByKey = new Map<string, PermissionWithLabel>(labelled.map((permission) => [permissionKey(permission), permission]));
  const managerIds = new Set(managerRows.map((row) => row.id));

  const territoryAccounts = new Map<
    string,
    ReturnType<typeof toAccount> & { territories: { label: string; type: Permission['type'] }[] }
  >();
  for (const row of territoryRows) {
    if (managerIds.has(row.id)) {
      continue;
    }
    const account = territoryAccounts.get(row.id) ?? { ...toAccount(row), territories: [] };
    account.territories.push({
      label: labelByKey.get(permissionKey({ resource_id: row.resource_id ?? '', type: row.type }))?.label ?? row.resource_id ?? '',
      type: row.type,
    });
    territoryAccounts.set(row.id, account);
  }

  return {
    // `labelled` follows the order of the rows it was built from: the managers come first
    managers: managerRows.map((row, index) => ({
      ...toAccount(row),
      // names of the territories the permission is restricted to, null when it covers the whole network
      sector: row.territory_codes ? (labelled[index]?.territory_labels ?? row.territory_codes) : null,
    })),
    territoryAccounts: [...territoryAccounts.values()],
  };
};
