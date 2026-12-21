import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_COMPLETED,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_IRRELEVANT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS,
} from '@/modules/chaleur-renouvelable/constants';
import { sendEmailTemplate } from '@/modules/email';
import { kdb } from '@/server/db/kysely';
import { cleanDatabase, type SeedDemandInput, seedReseauDeChaleur } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import type { TestCase } from '@/tests/trpc-helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }) }));

import { sendContactChecks } from './demandeur-contact-check';
import {
  ccrtId,
  daysAgo,
  formatDate,
  getContactCheckState,
  NETWORK_ID,
  otherCcrtId,
  seedAccounts,
  seedDueDemand,
  seedDueRenewableHeatDemand,
} from './test-fixtures';

const sentMail = vi.mocked(sendEmailTemplate);
const sentTypes = () => sentMail.mock.calls.map((call) => call[0]);

beforeEach(async () => {
  await cleanDatabase();
  sentMail.mockClear();
  await seedAccounts();
});

describe('sendContactChecks', () => {
  it.each([
    { label: 'connection demand', seed: seedDueDemand, table: 'demands' },
    { label: 'renewable heat demand', seed: seedDueRenewableHeatDemand, table: 'demands_chaleur_renouvelable' },
  ] as const)('releases the once-only reservation for an excluded $label and retries on a later run', async ({ seed, table }) => {
    const demand = await seed();
    sentMail.mockResolvedValueOnce(null);
    await sendContactChecks();
    expect((await getContactCheckState(table, demand.id)).sent_emails).toStrictEqual({});
    await sendContactChecks();
    expect((await getContactCheckState(table, demand.id)).sent_emails).toStrictEqual({ contact_check: expect.any(String) });
    expect(sentMail).toHaveBeenCalledTimes(2);
  });

  describe('connection demands', () => {
    const cases: TestCase<SeedDemandInput, boolean>[] = [
      { expectedOutput: true, input: {}, label: 'sends 60 days after the demand was taken in charge' },
      { expectedOutput: false, input: { handled_at: daysAgo(59) }, label: 'waits for the 60 days' },
      { expectedOutput: false, input: { handled_at: null }, label: 'ignores a demand never taken in charge' },
      { expectedOutput: true, input: { legacy: { Status: DEMANDE_STATUS.DONE } }, label: 'sends whatever the status reached since' },
      {
        expectedOutput: false,
        input: { legacy: { Status: DEMANDE_STATUS.TO_PROCESS } },
        label: 'waits while the demand is back to « À traiter »',
      },
      { expectedOutput: false, input: { legacy: { Status: undefined } }, label: 'treats a demand without status as « À traiter »' },
      { expectedOutput: false, input: { legacy: { Status: DEMANDE_STATUS.UNREALISABLE } }, label: 'ignores a « Non réalisable » demand' },
      { expectedOutput: false, input: { network_id: null, network_type: null }, label: 'ignores a demand without network' },
      { expectedOutput: false, input: { validated: false }, label: 'ignores a demand not validated' },
      { expectedOutput: false, input: { deleted_at: new Date() }, label: 'ignores a deleted demand' },
      { expectedOutput: false, input: { requester_contacted: false }, label: 'ignores a demand whose requester already answered' },
      {
        expectedOutput: false,
        input: { sent_emails: JSON.stringify({ contact_check: daysAgo(1).toISOString() }) },
        label: 'never sends twice',
      },
      {
        expectedOutput: false,
        input: { legacy: { 'Date de la demande': daysAgo(61 + 400).toISOString() } },
        label: 'ignores a demand filed more than 12 months before it was taken in charge',
      },
      {
        expectedOutput: true,
        input: { legacy: { 'Date de la demande': daysAgo(61 + 300).toISOString() } },
        label: 'sends for a demand filed less than 12 months before it was taken in charge',
      },
    ];

    it.each(cases)('$label', async ({ input, expectedOutput }) => {
      await seedDueDemand(input);

      await sendContactChecks();

      expect(sentTypes()).toStrictEqual(expectedOutput ? ['demands.demandeur.verification-contact'] : []);
    });

    it('names the manager and the network, reserves the email and creates the token of the answer links', async () => {
      await seedReseauDeChaleur({
        Gestionnaire: 'ENGIE Solutions',
        id_fcu: NETWORK_ID,
        nom_reseau: 'Réseau de Stains',
        ouvert_aux_raccordements: true,
      });
      const demand = await seedDueDemand();

      await sendContactChecks();
      await sendContactChecks();

      const state = await getContactCheckState('demands', demand.id);
      expect(state).toStrictEqual({
        requester_contact_comment: null,
        requester_contacted: null,
        requester_token: expect.any(String),
        sent_emails: { contact_check: expect.any(String) },
      });
      expect(sentMail.mock.calls).toStrictEqual([
        [
          'demands.demandeur.verification-contact',
          { email: 'demandeur@example.fr' },
          {
            address: '15 rue Victor Renelle 93240 Stains',
            date: formatDate(daysAgo(90)),
            firstName: 'Alain',
            managerName: 'ENGIE Solutions',
            networkName: 'Réseau de Stains',
            token: state.requester_token,
          },
          { demandId: demand.id, onExcluded: 'skip' },
        ],
      ]);
    });

    it('keeps the token of the former survey and leaves the manager unnamed when the network has none', async () => {
      const token = uuid(900);
      await seedDueDemand({ requester_token: token });

      await sendContactChecks();

      expect(sentMail.mock.calls[0][2]).toMatchObject({ managerName: null, networkName: null, token });
    });

    it('frees the reservation when the email could not be sent, so that the next run sends it', async () => {
      const demand = await seedDueDemand();
      sentMail.mockRejectedValueOnce(new Error('SMTP failure'));

      await expect(sendContactChecks()).rejects.toThrow('SMTP failure');
      expect((await getContactCheckState('demands', demand.id)).sent_emails).toStrictEqual({});

      await sendContactChecks();
      expect(sentTypes()).toStrictEqual(['demands.demandeur.verification-contact', 'demands.demandeur.verification-contact']);
    });
  });

  describe('accompaniment demands', () => {
    const cases: TestCase<Parameters<typeof seedDueRenewableHeatDemand>[0], boolean>[] = [
      { expectedOutput: true, input: {}, label: 'sends 60 days after the demand was taken in charge' },
      { expectedOutput: false, input: { handled_at: daysAgo(59) }, label: 'waits for the 60 days' },
      {
        expectedOutput: true,
        input: { status: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_COMPLETED },
        label: 'sends whatever the status reached since',
      },
      {
        expectedOutput: false,
        input: { status: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS },
        label: 'waits while the demand is back to « À traiter »',
      },
      {
        expectedOutput: false,
        input: { status: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_IRRELEVANT },
        label: 'ignores a « Non pertinent » demand',
      },
      { expectedOutput: false, input: { validated: false }, label: 'ignores a demand not validated' },
      { expectedOutput: false, input: { requester_contacted: true }, label: 'ignores a demand whose requester already answered' },
      {
        expectedOutput: false,
        input: { created_at: daysAgo(61 + 400) },
        label: 'ignores a demand filed more than 12 months before it was taken in charge',
      },
    ];

    it.each(cases)('$label', async ({ input, expectedOutput }) => {
      await seedDueRenewableHeatDemand(input);

      await sendContactChecks();

      expect(sentTypes()).toStrictEqual(expectedOutput ? ['demands.demandeur.verification-contact-chaleur-renouvelable'] : []);
    });

    it('names the structure of the account that first took the demand in charge', async () => {
      const demand = await seedDueRenewableHeatDemand();
      const statusChange = (authorId: string, createdAt: Date) => ({
        author_id: authorId,
        context_id: demand.id,
        context_type: 'ccrt_demand',
        created_at: createdAt,
        data: JSON.stringify({
          changes: {
            status: { from: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS, to: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT },
          },
        }),
        type: 'ccrt_demand_updated' as const,
      });
      await kdb
        .insertInto('events')
        .values([statusChange(otherCcrtId, daysAgo(40)), statusChange(ccrtId, daysAgo(61))])
        .execute();

      await sendContactChecks();

      expect(sentMail.mock.calls).toStrictEqual([
        [
          'demands.demandeur.verification-contact-chaleur-renouvelable',
          { email: demand.email },
          {
            address: demand.address,
            advisorName: 'ALEC Test',
            date: formatDate(daysAgo(90)),
            firstName: demand.first_name,
            token: (await getContactCheckState('demands_chaleur_renouvelable', demand.id)).requester_token,
          },
          { ccrtDemandId: demand.id, onExcluded: 'skip' },
        ],
      ]);
    });
  });
});
