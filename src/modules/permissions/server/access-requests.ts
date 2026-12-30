import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import type { Context } from '@/modules/config/server/context-builder';
import { createUserEvent } from '@/modules/events/server/service';
import { createNetworkChangeRequest } from '@/modules/network-change-requests/server/service';
import { searchNetworks } from '@/modules/reseaux/server/service';
import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { adminRoute, authRoute, demandAccessRoute, route, router } from '@/modules/trpc/server';
import { kdb } from '@/server/db/kysely';

import { getEffectiveRcuAccess, type ReviewedScope, zAccessRequest, zNetworkTarget, zReferralRequest, zReview } from '../access';
import { reviewAccessRequest } from './access-review';
import { resolvePermissionsWithLabels, searchTerritories } from './search';
import { submitAccessRequest } from './submit';

const invalid = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message });

async function requireRcuWrite(ctx: Context, input: Pick<ReviewedScope, 'type' | 'resource_id'>, extent: 'whole' | 'partial' = 'whole') {
  const permissions = await ctx.getPermissions();
  if (
    ctx.user.role !== 'admin' &&
    !permissions.some(
      (p) =>
        p.type === input.type &&
        p.resource_id === input.resource_id &&
        (extent === 'partial' || !p.territory_codes) &&
        getEffectiveRcuAccess(ctx.user.role, p) === 'write'
    )
  ) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }
}

const noteRoute = demandAccessRoute.input(zNetworkTarget).use(async ({ ctx, input, next }) => {
  if (ctx.anonymize || (ctx.user.role !== 'gestionnaire' && ctx.user.role !== 'admin')) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }
  await requireRcuWrite(ctx, input, 'partial');
  const network_id = Number(input.resource_id);
  const network = await kdb
    .selectFrom(input.type === 'reseau_de_chaleur' ? 'reseaux_de_chaleur' : 'zones_et_reseaux_en_construction')
    .select('id_fcu')
    .where('id_fcu', '=', network_id)
    .executeTakeFirst();
  if (!network) {
    throw new TRPCError({ code: 'NOT_FOUND' });
  }
  return next({ ctx: { network_id } });
});

export const accessRouter = router({
  notes: {
    add: noteRoute.input(z.object({ body: z.string().trim().min(1).max(250) })).mutation(async ({ ctx, input }) => {
      await kdb
        .insertInto('network_notes')
        .values({ author_id: ctx.user.id, body: input.body, network_id: ctx.network_id, network_type: input.type })
        .execute();
    }),
    list: noteRoute.query(({ ctx, input }) =>
      kdb
        .selectFrom('network_notes as n')
        .leftJoin('users as u', 'u.id', 'n.author_id')
        .select(['n.id', 'n.created_at', 'n.body', 'u.first_name', 'u.last_name'])
        .where('n.network_type', '=', input.type)
        .where('n.network_id', '=', ctx.network_id)
        .orderBy('n.created_at', 'desc')
        .execute()
    ),
  },
  proposeOpening: demandAccessRoute.input(zNetworkTarget.extend({ open: z.boolean() })).mutation(async ({ ctx, input }) => {
    await requireRcuWrite(ctx, input);
    const user = await kdb
      .selectFrom('users')
      .select(['email', 'first_name', 'last_name', 'role', 'structure_name'])
      .where('id', '=', ctx.user.id)
      .executeTakeFirstOrThrow();
    if (!user.first_name || !user.last_name) {
      throw invalid('Renseignez votre nom et prénom dans votre profil.');
    }
    const [target] = await resolvePermissionsWithLabels([input]);
    await createNetworkChangeRequest(
      {
        contact: {
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          structure: user.structure_name ?? undefined,
          type: user.role === 'collectivite' ? 'collectivite' : 'exploitant',
        },
        files: [],
        kind: 'fiche',
        network: { id: Number(input.resource_id), type: input.type },
        networkLabel: target.label,
        payload: { ouvertAuxRaccordements: input.open },
      },
      { logger: ctx.logger, userId: ctx.user.id }
    );
  }),
  queue: adminRoute.query(() =>
    kdb
      .selectFrom('access_requests as r')
      .innerJoin('users as u', 'r.requester_id', 'u.id')
      .selectAll('r')
      .select(['u.first_name', 'u.last_name', 'u.email', 'u.structure_name', 'u.structure_type', 'u.phone'])
      .where('r.notified_at', 'is', null)
      .orderBy('r.created_at')
      .execute()
  ),
  refer: demandAccessRoute.input(zReferralRequest).mutation(async ({ ctx, input: { contact, ...scope } }) => {
    await requireRcuWrite(ctx, scope);
    await submitAccessRequest(kdb, ctx.user.id, 'referral', { comment: '', scopes: [{ ...scope, renewable_access: 'none' }] }, contact);
  }),
  review: adminRoute.input(zReview).mutation(async ({ ctx, input }) => {
    await reviewAccessRequest(input, ctx.user.id);
  }),
  search: route
    .meta({ rateLimit: rateLimitPolicies.heavyRead })
    .input(z.string().trim().min(2).max(100))
    .query(async ({ input }) => {
      const [networks, territories] = await Promise.all([
        searchNetworks(input, { excludeLinkedExtensions: true }),
        searchTerritories(input),
      ]);
      return [
        ...territories.map((t) => ({ label: t.label, resource_id: t.code, type: t.type })),
        ...networks.map((n) => ({
          label: [n.nom_reseau || `Réseau ${n.id_fcu}`, n.identifiant_reseau].filter(Boolean).join(' · '),
          resource_id: String(n.id_fcu),
          type: n.network_type,
        })),
      ];
    }),
  submit: authRoute.input(zAccessRequest).mutation(({ ctx, input }) => submitAccessRequest(kdb, ctx.user.id, 'extension', input)),
  suggestedReferrals: demandAccessRoute.query(async ({ ctx }) => {
    if (ctx.anonymize) {
      return [];
    }
    const rows = await kdb
      .selectFrom('access_requests')
      .select(['id', 'contact', 'scopes'])
      .where('kind', '=', 'referral')
      .where('requester_id', '=', ctx.user.id)
      .orderBy('created_at', 'desc')
      .execute();
    return rows.map(({ id, contact, scopes: [scope] }) => ({
      decision: scope.decision,
      id,
      label: scope.label,
      name: [contact?.first_name, contact?.last_name].join(' '),
    }));
  }),
  withdraw: demandAccessRoute.input(zNetworkTarget).mutation(async ({ ctx, input }) => {
    await kdb.transaction().execute(async (tx) => {
      await tx
        .deleteFrom('user_permissions')
        .where('user_id', '=', ctx.user.id)
        .where('type', '=', input.type)
        .where('resource_id', '=', input.resource_id)
        .where((eb) => eb.or([eb('rcu_access', 'is', null), eb('rcu_access', '=', 'write')]))
        .returning('id')
        .executeTakeFirstOrThrow(() => new TRPCError({ code: 'FORBIDDEN' }));
      await createUserEvent(
        {
          author_id: ctx.user.id,
          context_id: ctx.user.id,
          context_type: 'user',
          data: { added: [], removed: [input], user_email: ctx.user.email },
          type: 'user_permissions_updated',
        },
        tx
      );
    });
  }),
});
