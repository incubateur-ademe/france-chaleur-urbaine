import type { NextApiRequest, NextApiResponse } from 'next';

import { createRateLimiter, type RateLimitPolicy, rateLimitError } from '../rate-limit';

/**
 * Rate limiter for a Next.js API route: resolves when the request is accepted, rejects with `rateLimitError` (429 in
 * `handleRouteErrors`) otherwise. Routes get it through the `rateLimit` option of `handleRouteErrors`.
 */
export function createNextApiRateLimiter(policy: RateLimitPolicy) {
  const rateLimiter = createRateLimiter(policy);

  return (request: NextApiRequest, response: NextApiResponse) =>
    new Promise<void>((resolve, reject) => {
      void rateLimiter(request as any, response as any, (error?: unknown) => (error ? reject(rateLimitError) : resolve()));
    });
}
