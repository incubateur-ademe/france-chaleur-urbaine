import { describe, expect, it } from 'vitest';

import type { TestCase } from '@/tests/trpc-helpers';

import { toClientVariables } from './db-copy';

describe('toClientVariables', () => {
  type ClientVariablesTestCase = TestCase<{ databaseUrl: string; platform: NodeJS.Platform }, ReturnType<typeof toClientVariables>>;

  const cases: ClientVariablesTestCase[] = [
    {
      expectedOutput: {
        PGDATABASE: 'postgres',
        PGHOST: 'localhost',
        PGPASSWORD: 'postgres_fcu',
        PGPORT: '5432',
        PGSSLMODE: 'prefer',
        PGUSER: 'postgres',
      },
      input: { databaseUrl: 'postgres://postgres:postgres_fcu@localhost:5432/postgres', platform: 'linux' },
      label: 'local database on Linux',
    },
    {
      expectedOutput: {
        PGDATABASE: 'fcu_preprod',
        PGHOST: 'host.docker.internal',
        PGPASSWORD: 'secret',
        PGPORT: '11000',
        PGSSLMODE: 'prefer',
        PGUSER: 'fcu',
      },
      input: { databaseUrl: 'postgres://fcu:secret@127.0.0.1:11000/fcu_preprod', platform: 'darwin' },
      label: 'tunnel on the host outside Linux → reached through host.docker.internal',
    },
    {
      expectedOutput: {
        PGDATABASE: 'fcu_prod',
        PGHOST: 'db.example.org',
        PGPASSWORD: 'p@ss:w/rd',
        PGPORT: '5432',
        PGSSLMODE: 'require',
        PGUSER: 'fcu',
      },
      input: { databaseUrl: 'postgresql://fcu:p%40ss%3Aw%2Frd@db.example.org/fcu_prod?sslmode=no-verify', platform: 'darwin' },
      label: 'remote host, encoded password, default port, node-postgres only sslmode',
    },
    {
      expectedOutput: {
        PGDATABASE: 'fcu_prod',
        PGHOST: '127.0.0.1',
        PGPASSWORD: 'secret',
        PGPORT: '10001',
        PGSSLMODE: 'verify-full',
        PGUSER: 'fcu',
      },
      input: { databaseUrl: 'postgres://fcu:secret@127.0.0.1:10001/fcu_prod?sslmode=verify-full', platform: 'linux' },
      label: 'libpq sslmode kept as is',
    },
  ];

  it.each(cases)('$label', ({ input, expectedOutput }) => {
    expect(toClientVariables(input.databaseUrl, input.platform)).toStrictEqual(expectedOutput);
  });
});
