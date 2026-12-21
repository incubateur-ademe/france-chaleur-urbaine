import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT } from '@/modules/chaleur-renouvelable/constants';
import { sendEmailTemplate } from '@/modules/email';
import { emails } from '@/modules/email/email.config';
import { cleanDatabase } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller, type TestCase } from '@/tests/trpc-helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }) }));

import { isContactCheckTokenKnown, recordContactCheckAnswer } from './demandeur-answer';
import {
  ccrtId,
  daysAgo,
  formatDate,
  getContactCheckState,
  listEvents,
  managerId,
  seedAccounts,
  seedDueDemand,
  seedDueRenewableHeatDemand,
} from './test-fixtures';

const sentMail = vi.mocked(sendEmailTemplate);
const sentTypes = () => sentMail.mock.calls.map((call) => call[0]);
const recipientIds = () => sentMail.mock.calls.map((call) => call[1].id).sort();

beforeEach(async () => {
  await cleanDatabase();
  sentMail.mockClear();
  await seedAccounts();
});

describe('isContactCheckTokenKnown', () => {
  const demandToken = uuid(951);
  const deletedDemandToken = uuid(952);
  const renewableHeatDemandToken = uuid(953);

  beforeEach(async () => {
    await Promise.all([
      seedDueDemand({ requester_token: demandToken }),
      seedDueDemand({ deleted_at: new Date(), requester_token: deletedDemandToken }),
      seedDueRenewableHeatDemand({ requester_token: renewableHeatDemandToken }),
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
  it('records the answer of a known token', async () => {
    const token = uuid(955);
    const demand = await seedDueDemand({ requester_token: token });

    expect(await recordContactCheckAnswer(token, true)).toStrictEqual(true);
    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(true);
  });

  it('records nothing and does not fail for an unknown token', async () => {
    const demand = await seedDueDemand({ requester_token: uuid(956) });

    expect(await recordContactCheckAnswer(uuid(957), true)).toStrictEqual(false);
    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(null);
  });
});

describe('demandContactCheck.submitAnswer', () => {
  it('answers NOT_FOUND for an unknown token and for a deleted demand', async () => {
    const token = uuid(901);
    await seedDueDemand({ deleted_at: new Date(), requester_token: token });
    const caller = createTestCaller(null);

    await expect(caller.demandContactCheck.submitAnswer({ contacted: false, token })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(caller.demandContactCheck.submitAnswer({ contacted: false, token: uuid(902) })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('records a « yes » without reminding anyone', async () => {
    const token = uuid(903);
    const demand = await seedDueDemand({ requester_token: token });

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: true, token });

    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(true);
    expect(sentTypes()).toStrictEqual([]);
    expect(await listEvents()).toStrictEqual([
      { context_id: demand.id, context_type: 'demand', data: { recontacted: true }, type: 'demand_satisfaction_submitted' },
    ]);
  });

  it('reminds once the active accounts with a permission on the network after a « no », and traces it on the demand', async () => {
    const token = uuid(904);
    const demand = await seedDueDemand({ requester_token: token });
    const caller = createTestCaller(null);

    await caller.demandContactCheck.submitAnswer({ contacted: false, token });
    await caller.demandContactCheck.submitAnswer({ contacted: false, token });

    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(false);
    expect(sentMail.mock.calls).toStrictEqual([
      [
        'demands.gestionnaire.demandeur-non-contacte',
        { email: expect.any(String), id: managerId },
        { address: '15 rue Victor Renelle 93240 Stains', handledDate: formatDate(daysAgo(61)), status: DEMANDE_STATUS.RECONTACTED },
        { onExcluded: 'skip', trace: false },
      ],
    ]);
    const answerEvent = {
      context_id: demand.id,
      context_type: 'demand',
      data: { recontacted: false },
      type: 'demand_satisfaction_submitted',
    };
    expect(await listEvents()).toStrictEqual([
      answerEvent,
      answerEvent,
      {
        context_id: demand.id,
        context_type: 'demand',
        data: {
          email_label: emails['demands.gestionnaire.demandeur-non-contacte'].label,
          email_type: 'demands.gestionnaire.demandeur-non-contacte',
          recipients: [{ id: managerId, message_id: 'test-message-id', type: 'user' }],
        },
        type: 'email_sent',
      },
    ]);
  });

  it('reminds the managers after a « no » to a link of the former survey, without a handling date', async () => {
    const token = uuid(905);
    await seedDueDemand({ handled_at: null, legacy: { Status: undefined }, requester_token: token });

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: false, token });

    expect(sentMail.mock.calls.map((call) => call[2])).toStrictEqual([
      { address: '15 rue Victor Renelle 93240 Stains', handledDate: null, status: DEMANDE_STATUS.TO_PROCESS },
    ]);
  });

  it('records the answer even when the reminder cannot be sent', async () => {
    const token = uuid(906);
    const demand = await seedDueDemand({ requester_token: token });
    sentMail.mockRejectedValueOnce(new Error('SMTP failure'));

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: false, token });

    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(false);
  });

  it('reminds every CCRT account with access to an accompaniment demand after a « no »', async () => {
    const token = uuid(907);
    const demand = await seedDueRenewableHeatDemand({ requester_token: token });

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: false, token });

    expect((await getContactCheckState('demands_chaleur_renouvelable', demand.id)).requester_contacted).toStrictEqual(false);
    expect(sentMail.mock.calls).toStrictEqual([
      [
        'demands.ccrt.demandeur-non-contacte',
        expect.objectContaining({ id: ccrtId }),
        {
          address: demand.address,
          demandUrl: `/pro/demandes-chaleur-renouvelable?demandes_chaleur_renouvelable_ccrt_search=${demand.id}`,
          handledDate: formatDate(daysAgo(61)),
          status: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
        },
        { onExcluded: 'skip', trace: false },
      ],
    ]);
    expect(recipientIds()).toStrictEqual([ccrtId]);
  });
});

describe('demandContactCheck.addComment', () => {
  it('stores the trimmed comment of the requester and traces it', async () => {
    const token = uuid(908);
    const demand = await seedDueDemand({ requester_token: token });

    await createTestCaller(null).demandContactCheck.addComment({ comment: '  Aucun appel reçu  ', token });

    expect((await getContactCheckState('demands', demand.id)).requester_contact_comment).toStrictEqual('Aucun appel reçu');
    expect(await listEvents()).toStrictEqual([
      {
        context_id: demand.id,
        context_type: 'demand',
        data: { comment: 'Aucun appel reçu' },
        type: 'demand_satisfaction_comment_submitted',
      },
    ]);
  });

  it('answers NOT_FOUND for an unknown token', async () => {
    await expect(createTestCaller(null).demandContactCheck.addComment({ comment: 'Bonjour', token: uuid(909) })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
