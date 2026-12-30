import type { Context } from '@/modules/config/server/context-builder';
import { kdb, sql } from '@/server/db/kysely';
import { userRolesWithPermissionsHeatNetwork } from '@/types/enum/UserRole';

import { canManageNetwork } from '../access';
import { isNetworkPermissionType } from './helpers';
import { resolvePermissionsWithLabels } from './search';

export async function listPerimeter(ctx: Context) {
  const permissions = await resolvePermissionsWithLabels(await ctx.getPermissions());
  const networks = permissions.filter((p) => isNetworkPermissionType(p.type));
  const ids = networks.map((p) => Number(p.resource_id));
  if (!ids.length) {
    return permissions.map((p) => ({ ...p, network: null }));
  }
  const [existing, construction] = await Promise.all([
    kdb
      .selectFrom('reseaux_de_chaleur')
      .select([
        'id_fcu',
        'organization_id',
        'nom_reseau',
        'communes',
        'Gestionnaire as gestionnaire',
        'MO as maitre_ouvrage',
        'Identifiant reseau as sncu',
        'has_trace',
        'has_PDP',
        'reseaux classes as is_classe',
        'ouvert_aux_raccordements',
      ])
      .where('id_fcu', 'in', ids)
      .execute(),
    kdb
      .selectFrom('zones_et_reseaux_en_construction')
      .select([
        'id_fcu',
        'organization_id',
        'nom_reseau',
        'communes',
        'gestionnaire',
        'MO as maitre_ouvrage',
        'Identifiant reseau as sncu',
        'ouvert_aux_raccordements',
        sql<boolean>`geom is not null`.as('has_trace'),
        sql<boolean>`false`.as('has_PDP'),
        sql<boolean>`false`.as('is_classe'),
      ])
      .where('id_fcu', 'in', ids)
      .execute(),
  ]);
  const organizations = [...existing, ...construction].flatMap((n) => (n.organization_id ? [n.organization_id] : []));
  const holders = await kdb
    .selectFrom('user_permissions as p')
    .innerJoin('users as u', 'u.id', 'p.user_id')
    .select(['p.type', 'p.resource_id', 'u.email', 'p.rcu_access', 'p.territory_codes', 'p.user_id'])
    .where('u.active', '=', true)
    .where('u.role', 'in', userRolesWithPermissionsHeatNetwork)
    .where('p.resource_id', 'in', [...networks.map((p) => p.resource_id), ...organizations])
    .where(sql<boolean>`p.rcu_access is distinct from 'none'`)
    .orderBy('u.email')
    .execute();
  return permissions.map((p) => {
    const network = (p.type === 'reseau_de_chaleur' ? existing : p.type === 'reseau_en_construction' ? construction : []).find(
      (n) => String(n.id_fcu) === p.resource_id
    );
    const members = holders.filter(
      (h) =>
        (h.type === p.type && h.resource_id === p.resource_id) || (h.type === 'organization' && h.resource_id === network?.organization_id)
    );
    const writable = canManageNetwork(ctx.user.role, p);
    // Removing a direct grant leaves organization grants, including the caller's, intact.
    const remaining = members.filter((h) => h.rcu_access !== 'read' && (h.user_id !== ctx.user.id || h.type === 'organization'));
    const covered =
      remaining.some((h) => !h.territory_codes) ||
      p.territory_codes?.every((code) => remaining.some((h) => h.territory_codes?.includes(code)));
    return {
      ...p,
      network: network
        ? {
            ...network,
            emails: writable ? [...new Set(members.map((h) => h.email))].map((email) => (ctx.anonymize ? 'Anonyme' : email)) : [],
            last: writable && !covered,
            writable,
          }
        : null,
    };
  });
}
