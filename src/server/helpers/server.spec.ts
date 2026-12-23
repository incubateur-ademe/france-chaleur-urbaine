import type { NextApiRequest, NextApiResponse } from 'next';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import { describe, expect, it, vi } from 'vitest';

import { rateLimitError, rateLimitPolicies } from '@/modules/security/server/rate-limit';

import { handleRouteErrors } from './server';

/** Calls a route from `ip` and returns its response. */
const callRoute = async (route: ReturnType<typeof handleRouteErrors>, ip: string, method: RequestMethod = 'GET') => {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({ headers: { 'x-real-ip': ip }, method });
  await route(req, res);
  return res;
};

describe('handleRouteErrors rate limit', () => {
  it('applies the default policy to a route that declares none', async () => {
    const res = await callRoute(
      handleRouteErrors(() => ({ ok: true })),
      '10.1.0.1'
    );

    expect(res.statusCode).toStrictEqual(200);
    expect(res.getHeader('RateLimit-Policy')).toStrictEqual(
      `${rateLimitPolicies.default.limit};w=${rateLimitPolicies.default.windowMs / 1000}`
    );
  });

  it('answers 429 beyond the limit of the policy of the route, without running the handler', async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const route = handleRouteErrors(handler, { rateLimit: { limit: 2, windowMs: 60 * 1000 } });

    const statuses = [await callRoute(route, '10.1.0.2'), await callRoute(route, '10.1.0.2')].map((res) => res.statusCode);
    const refused = await callRoute(route, '10.1.0.2');

    expect(statuses).toStrictEqual([200, 200]);
    expect(refused.statusCode).toStrictEqual(429);
    expect(refused._getJSONData()).toStrictEqual({ message: rateLimitError.message });
    expect(handler).toHaveBeenCalledTimes(2);
    expect((await callRoute(route, '10.1.0.3')).statusCode).toStrictEqual(200);
  });

  it('does not count CORS preflights', async () => {
    const route = handleRouteErrors(() => ({ ok: true }), { rateLimit: { limit: 1, windowMs: 60 * 1000 } });

    await callRoute(route, '10.1.0.4', 'OPTIONS');
    await callRoute(route, '10.1.0.4', 'OPTIONS');

    expect((await callRoute(route, '10.1.0.4')).statusCode).toStrictEqual(200);
  });

  it('never refuses a route exempted with `rateLimit: false`', async () => {
    const res = await callRoute(
      handleRouteErrors(() => ({ ok: true }), { rateLimit: false }),
      '10.1.0.5'
    );

    expect(res.statusCode).toStrictEqual(200);
    expect(res.getHeader('RateLimit-Policy')).toStrictEqual(undefined);
  });
});
