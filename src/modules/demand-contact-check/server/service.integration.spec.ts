import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_COMPLETED,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_IRRELEVANT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS,
} from '@/modules/chaleur-renouvelable/constants';
import type { LegacyDemandValues } from '@/modules/demands/types';
import { sendEmailTemplate } from '@/modules/email';
import { emails } from '@/modules/email/email.config';
import { type Demands, type Insertable, kdb } from '@/server/db/kysely';
import { cleanDatabase, seedDemandeChaleurRenouvelable, seedReseauDeChaleur, seedTableUser } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller, type TestCase } from '@/tests/trpc-helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }) }));

import { sendContactChecks } from './service';

const sentMail = vi.mocked(sendEmailTemplate);

const NETWORK_ID = 7501;
const DEPARTEMENT = '13';

const managerId = uuid(801); // permission on the network of the demands
const inactiveManagerId = uuid(802); // same permission, inactive account
const otherNetworkManagerId = uuid(803); // permission on another network
const ccrtId = uuid(804); // CCRT with access to the accompaniment demands
const otherCcrtId = uuid(805); // CCRT of another territory

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const formatDate = (date: Date) => date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });

type SeedDemandInput = Partial<Omit<Insertable<Demands>, 'legacy_values'>> & { legacy?: Partial<LegacyDemandValues> };

/** A connection demand due for its contact check, unless overridden. */
const seedDemand = ({ legacy, ...overrides }: SeedDemandInput = {}) =>
  kdb
    .insertInto('demands')
    .values({
      handled_at: daysAgo(61),
      legacy_values: JSON.stringify({
        Adresse: '15 rue Victor Renelle 93240 Stains',
        'Date de la demande': daysAgo(90).toISOString(),
        Mail: 'demandeur@example.fr',
        Prénom: 'Alain',
        Status: DEMANDE_STATUS.RECONTACTED,
        ...legacy,
      }),
      network_id: NETWORK_ID,
      network_type: 'reseau_de_chaleur',
      validated: true,
      ...overrides,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

/** An accompaniment demand due for its contact check, unless overridden. */
const seedRenewableHeatDemand = (overrides: Parameters<typeof seedDemandeChaleurRenouvelable>[0] = {}) =>
  seedDemandeChaleurRenouvelable({
    created_at: daysAgo(90),
    departement_code: DEPARTEMENT,
    handled_at: daysAgo(61),
    status: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
    validated: true,
    ...overrides,
  });

const getContactCheckState = (table: 'demands' | 'demands_chaleur_renouvelable', demandId: string) =>
  kdb
    .selectFrom(table)
    .select(['requester_contacted', 'requester_contact_comment', 'requester_token', 'sent_emails'])
    .where('id', '=', demandId)
    .executeTakeFirstOrThrow();

const listEvents = () => kdb.selectFrom('events').select(['context_id', 'context_type', 'data', 'type']).orderBy('type').execute();

const sentTypes = () => sentMail.mock.calls.map((call) => call[0]);
const recipientIds = () => sentMail.mock.calls.map((call) => call[1].id).sort();

beforeEach(async () => {
  await cleanDatabase();
  sentMail.mockClear();
  await seedTableUser([
    { id: managerId, role: 'gestionnaire' },
    { active: false, id: inactiveManagerId, role: 'gestionnaire' },
    { id: otherNetworkManagerId, role: 'gestionnaire' },
    { id: ccrtId, role: 'ccrt', structure_name: 'ALEC Test' },
    { id: otherCcrtId, role: 'ccrt', structure_name: 'Autre structure' },
  ]);
  await kdb
    .insertInto('user_permissions')
    .values([
      { resource_id: String(NETWORK_ID), type: 'reseau_de_chaleur', user_id: managerId },
      { resource_id: String(NETWORK_ID), type: 'reseau_de_chaleur', user_id: inactiveManagerId },
      { resource_id: '9999', type: 'reseau_de_chaleur', user_id: otherNetworkManagerId },
      { resource_id: DEPARTEMENT, type: 'departement', user_id: ccrtId },
      { resource_id: '75', type: 'departement', user_id: otherCcrtId },
    ])
    .execute();
});

describe('sendContactChecks', () => {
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
      await seedDemand(input);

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
      const demand = await seedDemand();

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
          { demandId: demand.id },
        ],
      ]);
    });

    it('keeps the token of the former survey and leaves the manager unnamed when the network has none', async () => {
      const token = uuid(900);
      await seedDemand({ requester_token: token });

      await sendContactChecks();

      expect(sentMail.mock.calls[0][2]).toMatchObject({ managerName: null, networkName: null, token });
    });

    it('frees the reservation when the email could not be sent, so that the next run sends it', async () => {
      const demand = await seedDemand();
      sentMail.mockRejectedValueOnce(new Error('SMTP failure'));

      await expect(sendContactChecks()).rejects.toThrow('SMTP failure');
      expect((await getContactCheckState('demands', demand.id)).sent_emails).toStrictEqual({});

      await sendContactChecks();
      expect(sentTypes()).toStrictEqual(['demands.demandeur.verification-contact', 'demands.demandeur.verification-contact']);
    });
  });

  describe('accompaniment demands', () => {
    const cases: TestCase<Parameters<typeof seedRenewableHeatDemand>[0], boolean>[] = [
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
      await seedRenewableHeatDemand(input);

      await sendContactChecks();

      expect(sentTypes()).toStrictEqual(expectedOutput ? ['demands.demandeur.verification-contact-chaleur-renouvelable'] : []);
    });

    it('names the structure of the account that first took the demand in charge', async () => {
      const demand = await seedRenewableHeatDemand();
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
          { ccrtDemandId: demand.id },
        ],
      ]);
    });
  });
});

describe('demandContactCheck.submitAnswer', () => {
  it('answers NOT_FOUND for an unknown token and for a deleted demand', async () => {
    const token = uuid(901);
    await seedDemand({ deleted_at: new Date(), requester_token: token });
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
    const demand = await seedDemand({ requester_token: token });

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: true, token });

    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(true);
    expect(sentTypes()).toStrictEqual([]);
    expect(await listEvents()).toStrictEqual([
      { context_id: demand.id, context_type: 'demand', data: { recontacted: true }, type: 'demand_satisfaction_submitted' },
    ]);
  });

  it('reminds once the active accounts with a permission on the network after a « no », and traces it on the demand', async () => {
    const token = uuid(904);
    const demand = await seedDemand({ requester_token: token });
    const caller = createTestCaller(null);

    await caller.demandContactCheck.submitAnswer({ contacted: false, token });
    await caller.demandContactCheck.submitAnswer({ contacted: false, token });

    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(false);
    expect(sentMail.mock.calls).toStrictEqual([
      [
        'demands.gestionnaire.demandeur-non-contacte',
        { email: expect.any(String), id: managerId },
        { address: '15 rue Victor Renelle 93240 Stains', handledDate: formatDate(daysAgo(61)), status: DEMANDE_STATUS.RECONTACTED },
        { trace: false },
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
    await seedDemand({ handled_at: null, legacy: { Status: undefined }, requester_token: token });

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: false, token });

    expect(sentMail.mock.calls.map((call) => call[2])).toStrictEqual([
      { address: '15 rue Victor Renelle 93240 Stains', handledDate: null, status: DEMANDE_STATUS.TO_PROCESS },
    ]);
  });

  it('records the answer even when the reminder cannot be sent', async () => {
    const token = uuid(906);
    const demand = await seedDemand({ requester_token: token });
    sentMail.mockRejectedValueOnce(new Error('SMTP failure'));

    await createTestCaller(null).demandContactCheck.submitAnswer({ contacted: false, token });

    expect((await getContactCheckState('demands', demand.id)).requester_contacted).toStrictEqual(false);
  });

  it('reminds every CCRT account with access to an accompaniment demand after a « no »', async () => {
    const token = uuid(907);
    const demand = await seedRenewableHeatDemand({ requester_token: token });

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
        { trace: false },
      ],
    ]);
    expect(recipientIds()).toStrictEqual([ccrtId]);
  });
});

describe('demandContactCheck.addComment', () => {
  it('stores the trimmed comment of the requester and traces it', async () => {
    const token = uuid(908);
    const demand = await seedDemand({ requester_token: token });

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
