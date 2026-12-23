import { TRPCError } from '@trpc/server';

import { createRateLimiter, type RateLimitPolicy, rateLimitError, rateLimitPolicies } from '@/modules/security/server/rate-limit';

import type { TRoot } from '../context';

const DEFAULT_MESSAGE = 'Trop de requêtes. Veuillez réessayer plus tard.';

// One limiter per procedure, created at its first call and kept: its counters live as long as the process.
const rateLimiters = new Map<string, ReturnType<typeof createRateLimiter>>();

const getRateLimiter = (path: string, policy: RateLimitPolicy) => {
  const rateLimiter = rateLimiters.get(path) ?? createRateLimiter(policy);
  rateLimiters.set(path, rateLimiter);
  return rateLimiter;
};

/**
 * Rate limits every procedure per IP, with the policy of its `meta.rateLimit` (see the security module):
 * - `undefined`: `rateLimitPolicies.default`
 * - a policy: that policy, `route.meta({ rateLimit: rateLimitPolicies.publicWrite })`
 * - `false`: no rate limiting
 */
export function createRateLimitMiddleware(t: TRoot) {
  return t.middleware(async ({ meta, ctx, path, next }) => {
    const policy: RateLimitPolicy | false = meta?.rateLimit ?? rateLimitPolicies.default;
    if (policy === false) {
      return next();
    }

    await new Promise<void>((resolve, reject) => {
      void getRateLimiter(path, policy)(ctx.req as any, ctx.res as any, (error?: unknown) => {
        if (error === rateLimitError) {
          reject(new TRPCError({ code: 'TOO_MANY_REQUESTS', message: policy.message ?? DEFAULT_MESSAGE }));
        } else if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    return next();
  });
}
