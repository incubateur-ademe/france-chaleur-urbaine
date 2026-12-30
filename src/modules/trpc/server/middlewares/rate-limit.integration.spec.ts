import { describe, expect, it } from 'vitest';

import { type RateLimitPolicy, rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { appRouter } from '@/modules/trpc/trpc.config';
import { ObjectEntries } from '@/utils/typescript';

import type { Meta } from '../context';

// tRPC types `_def.procedures` as the nested routers, it holds every procedure under its full path
const flatProcedures = appRouter._def.procedures as unknown as Record<string, { _def: { meta?: Meta; type: 'query' | 'mutation' } }>;
const procedures = Object.entries(flatProcedures).map(([path, procedure]) => ({
  meta: procedure._def.meta,
  path,
  type: procedure._def.type,
}));

/** Name of the tier a policy comes from, `custom` when it is specific to the route. */
const getPolicyName = (policy: RateLimitPolicy) =>
  ObjectEntries(rateLimitPolicies).find(
    ([, candidate]) => candidate.limit === policy.limit && candidate.windowMs === policy.windowMs
  )?.[0] ?? 'custom';

describe('rate limit of the tRPC procedures', () => {
  // A public mutation creates data or sends emails for anyone: the default tier is too wide for it. A new one must
  // declare its policy (`route.meta({ rateLimit: rateLimitPolicies.… })`) and be listed here.
  it('gives every public mutation an explicit policy', () => {
    const publicMutations = procedures.filter((procedure) => procedure.type === 'mutation' && !procedure.meta?.auth);

    expect(
      Object.fromEntries(
        publicMutations.map((procedure) => [procedure.path, procedure.meta?.rateLimit ? getPolicyName(procedure.meta.rateLimit) : 'none'])
      )
    ).toStrictEqual({
      'auth.changePassword': 'authentication',
      'auth.resetPassword': 'authentication',
      'batEnr.createDemandeChaleurRenouvelable': 'publicWrite',
      'communesSansReseau.createDemande': 'publicWrite',
      'conversionTracking.recordEvent': 'tracking',
      'demandContactCheck.addComment': 'publicWrite',
      'demandContactCheck.submitAnswer': 'publicWrite',
      'demands.user.create': 'publicWrite',
      'demandTracking.request': 'custom',
      'networkChangeRequests.create': 'publicWrite',
      'simulationTracking.create': 'tracking',
      'simulationTracking.recordOutcome': 'tracking',
      'simulationTracking.update': 'tracking',
    });
  });

  it('gives the heavy public reads their tier', () => {
    const heavyReads = procedures.filter((procedure) => procedure.meta?.rateLimit === rateLimitPolicies.heavyRead);

    expect(heavyReads.map((procedure) => procedure.path).toSorted()).toStrictEqual([
      'data.exportPolygonSummary',
      'data.getDensiteThermiqueLineaire',
      'data.getPolygonSummary',
      'permissions.access.search',
      'reseaux.getNetworkGeometry',
      'reseaux.listNetworks',
    ]);
  });

  it('exempts no procedure', () => {
    expect(procedures.filter((procedure) => procedure.meta?.rateLimit === false).map((procedure) => procedure.path)).toStrictEqual([]);
  });
});
