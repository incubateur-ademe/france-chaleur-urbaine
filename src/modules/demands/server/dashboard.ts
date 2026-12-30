import { applyCcrtAccessFilter } from '@/modules/chaleur-renouvelable/server/ccrt-access';
import type { Context } from '@/modules/config/server/context-builder';
import { canManageNetwork, canViewOwnDemands, getEffectiveRenewableAccess } from '@/modules/permissions/access';
import { buildDemandAccessFilter } from '@/modules/permissions/server/demand-access';
import { kdb, sql } from '@/server/db/kysely';

import { closedStatuses, groupOf } from '../groups';

type DashboardCounts = {
  canManageNetworks?: boolean;
  requests?: number;
  toValidate?: number;
  own?: number;
  groups?: Record<ReturnType<typeof groupOf> | 'all', number>;
  renewable?: number;
};

// Do not download contact details or run the full address and history queries for counters.
export async function getDashboardCounts(ctx: Context): Promise<DashboardCounts> {
  const { user } = ctx;
  if (!canViewOwnDemands(user)) {
    return {};
  }
  if (user.role === 'admin') {
    const result = await kdb
      .selectFrom('access_requests')
      .select((eb) => [
        eb.fn.countAll().as('total'),
        eb
          .selectFrom('demands')
          .select((demand) => demand.fn.countAll().as('count'))
          .where('deleted_at', 'is', null)
          .where('validated', '=', false)
          .as('toValidate'),
      ])
      .where('notified_at', 'is', null)
      .executeTakeFirstOrThrow();
    return { requests: Number(result.total), toValidate: Number(result.toValidate) };
  }
  const demands = kdb
    .selectFrom('demands')
    .innerJoin('pro_eligibility_tests_addresses as address', 'address.demand_id', 'demands.id')
    .where('demands.deleted_at', 'is', null);
  if (user.role === 'professionnel') {
    const result = await demands
      .select((eb) => eb.fn.countAll().as('total'))
      .where('demands.user_id', '=', user.id)
      .where(sql<string>`coalesce(demands.legacy_values->>'Status', '')`, 'not in', closedStatuses)
      .executeTakeFirstOrThrow();
    return { own: Number(result.total) };
  }
  const permissions = await ctx.getPermissions();
  const hasHeat = user.role === 'ccrt' || permissions.some((p) => getEffectiveRenewableAccess(user.role, p) !== 'none');
  const [statuses, heat] = await Promise.all([
    buildDemandAccessFilter(
      user,
      permissions
    )(demands)
      .select((eb) => [sql<string>`demands.legacy_values->>'Status'`.as('status'), eb.fn.countAll().as('total')])
      .groupBy(sql`demands.legacy_values->>'Status'`)
      .execute(),
    hasHeat
      ? applyCcrtAccessFilter(kdb.selectFrom('demands_chaleur_renouvelable'), user, permissions)
          .select((eb) => eb.fn.countAll().as('total'))
          .executeTakeFirstOrThrow()
      : undefined,
  ]);
  const groups = { 'a-traiter': 0, all: 0, cloturees: 0, 'en-cours': 0 };
  for (const { status, total } of statuses) {
    groups[groupOf(status)] += Number(total);
    groups.all += Number(total);
  }
  return {
    canManageNetworks: permissions.some((p) => canManageNetwork(user.role, p)),
    groups,
    renewable: heat ? Number(heat.total) : undefined,
  };
}
