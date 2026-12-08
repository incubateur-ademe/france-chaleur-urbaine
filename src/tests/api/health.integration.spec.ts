import type { NextApiRequest, NextApiResponse } from 'next';
import { createMocks } from 'node-mocks-http';
import { afterEach, describe, expect, it, vi } from 'vitest';

import healthHandler from '@/pages/api/health';
import { kdb } from '@/server/db/kysely';

const callHealth = async (method: 'GET' | 'POST' = 'GET') => {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({ method });
  await healthHandler(req, res);
  return { body: res._getJSONData(), status: res._getStatusCode() };
};

describe('API /health', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers 200', async () => {
    expect(await callHealth()).toStrictEqual({ body: { status: 'ok' }, status: 200 });
  });

  it('still answers 200 when the database is unreachable', async () => {
    vi.spyOn(kdb, 'getExecutor').mockImplementation(() => {
      throw new Error('connect ECONNREFUSED 10.0.0.1:5432');
    });

    expect(await callHealth()).toStrictEqual({ body: { status: 'ok' }, status: 200 });
  });

  it('rejects other methods', async () => {
    expect((await callHealth('POST')).status).toBe(404);
  });
});
