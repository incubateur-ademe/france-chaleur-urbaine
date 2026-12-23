import type { NextApiRequest, NextApiResponse } from 'next';
import { createMocks } from 'node-mocks-http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type RateLimitPolicy, rateLimitError } from './rate-limit';
import { createNextApiRateLimiter } from './rate-limit/next-pages';

const MINUTE = 60 * 1000;

/** Sends one request from `ip` and tells whether the limiter let it through. */
const request = async (rateLimiter: ReturnType<typeof createNextApiRateLimiter>, ip = '10.0.0.1') => {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({ headers: { 'x-real-ip': ip } });
  return rateLimiter(req, res).then(
    () => 'accepted',
    (error: unknown) => (error === rateLimitError ? 'refused' : Promise.reject(error))
  );
};

describe('createNextApiRateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts `limit` requests per IP, then refuses until the window ends', async () => {
    const rateLimiter = createNextApiRateLimiter({ limit: 2, windowMs: MINUTE });

    expect([await request(rateLimiter), await request(rateLimiter), await request(rateLimiter)]).toStrictEqual([
      'accepted',
      'accepted',
      'refused',
    ]);
    expect(await request(rateLimiter, '10.0.0.2')).toStrictEqual('accepted');

    vi.advanceTimersByTime(MINUTE);

    expect(await request(rateLimiter)).toStrictEqual('accepted');
  });

  it('counts each limiter apart, even with the same IP', async () => {
    const policy = { limit: 1, windowMs: MINUTE };
    const first = createNextApiRateLimiter(policy);
    const second = createNextApiRateLimiter(policy);

    expect([await request(first), await request(first), await request(second)]).toStrictEqual(['accepted', 'refused', 'accepted']);
  });

  // Regression: with a store shared by every limiter, the last limiter created set the window of all of them.
  const creationOrders: [string, RateLimitPolicy[]][] = [
    [
      'short window created last',
      [
        { limit: 1, windowMs: 15 * MINUTE },
        { limit: 1, windowMs: MINUTE },
      ],
    ],
    [
      'long window created last',
      [
        { limit: 1, windowMs: MINUTE },
        { limit: 1, windowMs: 15 * MINUTE },
      ],
    ],
  ];
  it.each(creationOrders)('keeps the window of each limiter (%s)', async (_, policies) => {
    const rateLimiters = policies.map((policy) => ({ policy, rateLimiter: createNextApiRateLimiter(policy) }));
    await Promise.all(rateLimiters.map((entry) => request(entry.rateLimiter)));

    vi.advanceTimersByTime(MINUTE);

    const outcomes = await Promise.all(
      rateLimiters.map(async (entry) => ({ outcome: await request(entry.rateLimiter), windowMs: entry.policy.windowMs }))
    );
    expect(outcomes.toSorted((a, b) => a.windowMs - b.windowMs)).toStrictEqual([
      { outcome: 'accepted', windowMs: MINUTE },
      { outcome: 'refused', windowMs: 15 * MINUTE },
    ]);
  });
});
