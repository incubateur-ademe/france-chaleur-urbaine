import { beforeEach, describe, expect, it } from 'vitest';

import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedDemandeChaleurRenouvelable } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import type { TestCase } from '@/tests/trpc-helpers';

import { isContactCheckTokenKnown, recordContactCheckAnswer } from './service';

const demandToken = uuid(951);
const deletedDemandToken = uuid(952);
const renewableHeatDemandToken = uuid(953);

const seedDemand = (token: string, deletedAt: Date | null) =>
  kdb
    .insertInto('demands')
    .values({ deleted_at: deletedAt, legacy_values: JSON.stringify({}), requester_token: token, validated: true })
    .execute();

describe('isContactCheckTokenKnown', () => {
  beforeEach(async () => {
    await cleanDatabase();
    await Promise.all([
      seedDemand(demandToken, null),
      seedDemand(deletedDemandToken, new Date()),
      seedDemandeChaleurRenouvelable({ requester_token: renewableHeatDemandToken }),
    ]);
  });

  const cases: TestCase<string, boolean>[] = [
    { expectedOutput: true, input: demandToken, label: 'token of a connection demand' },
    { expectedOutput: true, input: renewableHeatDemandToken, label: 'token of an accompaniment demand' },
    { expectedOutput: false, input: deletedDemandToken, label: 'token of a deleted demand' },
    { expectedOutput: false, input: uuid(954), label: 'unknown token' },
  ];

  it.each(cases)('$label → $expectedOutput', async ({ input, expectedOutput }) => {
    expect(await isContactCheckTokenKnown(input)).toStrictEqual(expectedOutput);
  });
});

describe('recordContactCheckAnswer', () => {
  beforeEach(async () => {
    await cleanDatabase();
    await seedDemand(demandToken, null);
  });

  const getAnswers = () => kdb.selectFrom('demands').select('requester_contacted').execute();

  it('records the answer of a known token', async () => {
    expect(await recordContactCheckAnswer(demandToken, true)).toStrictEqual(true);
    expect(await getAnswers()).toStrictEqual([{ requester_contacted: true }]);
  });

  it('records nothing and does not fail for an unknown token', async () => {
    expect(await recordContactCheckAnswer(uuid(954), true)).toStrictEqual(false);
    expect(await getAnswers()).toStrictEqual([{ requester_contacted: null }]);
  });
});
