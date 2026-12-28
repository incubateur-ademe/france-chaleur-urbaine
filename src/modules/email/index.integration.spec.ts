import { beforeEach, describe, expect, it, vi } from 'vitest';

import { kdb, sql } from '@/server/db/kysely';
import { cleanDatabase } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import type { TestCase } from '@/tests/trpc-helpers';

const sendMail = vi.hoisted(() => vi.fn());
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail }) } }));

import { sendEmailTemplate } from '.';
import { emails } from './email.config';
import { recordEmailsSent } from './server/audit';

const demandId = uuid(701);
const otherDemandId = uuid(702);
const userId = uuid(703);
const otherUserId = uuid(704);

const listEmailEvents = () =>
  kdb
    .selectFrom('events')
    .select(['author_id', 'context_id', 'context_type', 'data'])
    .where('type', '=', 'email_sent')
    .orderBy('context_id')
    .orderBy(sql`data->>'email_type'`)
    .execute();

describe('sendEmailTemplate', () => {
  beforeEach(async () => {
    await cleanDatabase();
    sendMail.mockReset().mockResolvedValue({ messageId: '<message-1@fcu>' });
  });

  type TraceCase = {
    recipient: Parameters<typeof sendEmailTemplate>[1];
    options: Parameters<typeof sendEmailTemplate>[3];
  };

  const traceCases: TestCase<TraceCase, Awaited<ReturnType<typeof listEmailEvents>>>[] = [
    {
      expectedOutput: [
        {
          author_id: null,
          context_id: demandId,
          context_type: 'demand',
          data: {
            email_label: emails['auth.utilisateur.double-authentification-activee'].label,
            email_type: 'auth.utilisateur.double-authentification-activee',
            recipients: [{ message_id: '<message-1@fcu>', type: 'requester' }],
          },
        },
      ],
      input: { options: { demandId }, recipient: { email: 'demandeur@example.fr' } },
      label: 'a requester without account is traced on the demand, without its address',
    },
    {
      expectedOutput: [
        {
          author_id: null,
          context_id: userId,
          context_type: 'user',
          data: {
            email_label: emails['auth.utilisateur.double-authentification-activee'].label,
            email_type: 'auth.utilisateur.double-authentification-activee',
            recipients: [{ id: userId, message_id: '<message-1@fcu>', type: 'user' }],
          },
        },
      ],
      input: { options: { userId }, recipient: { email: 'compte@example.fr', id: userId } },
      label: 'an account is traced by its id',
    },
    {
      expectedOutput: [],
      input: { options: { trace: false }, recipient: { email: 'compte@example.fr', id: userId } },
      label: 'nothing is recorded when the caller traces the send itself',
    },
  ];

  it.each(traceCases)('$label', async ({ input, expectedOutput }) => {
    const sent = await sendEmailTemplate('auth.utilisateur.double-authentification-activee', input.recipient, {}, input.options);

    expect(sent).toStrictEqual({ messageId: '<message-1@fcu>' });
    expect(sendMail.mock.calls.map(([mail]) => mail.to)).toStrictEqual([input.recipient.email]);
    expect(await listEmailEvents()).toStrictEqual(expectedOutput);
  });

  it.each([
    { email: 'BLOCKED@test.local', label: 'main recipient', options: { userId } },
    { email: 'allowed@test.local', label: 'Cc array', options: { cc: ['Name <BLOCKED@test.local>'], userId } },
    { email: 'allowed@test.local', label: 'Cc group', options: { cc: 'Team: allowed@test.local, BLOCKED@test.local;', userId } },
    { email: 'allowed@test.local', label: 'Bcc object', options: { bcc: { address: 'BLOCKED@test.local', name: 'Recipient' }, userId } },
    {
      email: 'allowed@test.local',
      label: 'nested Cc objects',
      options: { cc: [[{ group: [{ address: 'BLOCKED@test.local' }], name: 'Group' }]], userId },
    },
  ])('refuses an excluded $label without SMTP or sent audit', async ({ email, options }) => {
    await kdb
      .insertInto('email_blocked_contacts')
      .values({ blocked_at: new Date('2020-01-01'), email: 'blocked@test.local', reason_code: 'hardBounce' })
      .execute();
    await expect(sendEmailTemplate('auth.utilisateur.double-authentification-activee', { email }, {}, options)).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
    expect(sendMail).not.toHaveBeenCalled();
    expect(await listEmailEvents()).toStrictEqual([]);
  });

  it('resumes sending after explicit removal of the local exclusion', async () => {
    await kdb
      .insertInto('email_blocked_contacts')
      .values({ blocked_at: new Date(), email: 'blocked@test.local', reason_code: 'hardBounce' })
      .execute();
    await kdb.deleteFrom('email_blocked_contacts').where('email', '=', 'blocked@test.local').execute();
    await sendEmailTemplate('auth.utilisateur.double-authentification-activee', { email: 'blocked@test.local' }, {}, { userId });
    expect(sendMail).toHaveBeenCalledOnce();
    expect(await listEmailEvents()).toHaveLength(1);
  });

  it('skips an excluded recipient and continues with the next email without SMTP or audit for the skipped send', async () => {
    await kdb
      .insertInto('email_blocked_contacts')
      .values({ blocked_at: new Date(), email: 'blocked@test.local', reason_code: 'hardBounce' })
      .execute();
    const beforeSmtp = vi.fn().mockResolvedValue(true);
    const skipped = await sendEmailTemplate(
      'auth.utilisateur.double-authentification-activee',
      { email: 'blocked@test.local' },
      {},
      { beforeSmtp, onExcluded: 'skip', userId }
    );
    expect(skipped).toBeNull();
    expect(beforeSmtp).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
    expect(await listEmailEvents()).toStrictEqual([]);
    const sent = await sendEmailTemplate(
      'auth.utilisateur.double-authentification-activee',
      { email: 'allowed@test.local' },
      {},
      { beforeSmtp, onExcluded: 'skip', userId }
    );
    expect(sent).toStrictEqual({ messageId: '<message-1@fcu>' });
    expect(sendMail.mock.calls.map(([mail]) => mail.to)).toStrictEqual(['allowed@test.local']);
    expect(await listEmailEvents()).toHaveLength(1);
  });

  it('skips SMTP and audit when the final check declines delivery', async () => {
    const result = await sendEmailTemplate(
      'auth.utilisateur.double-authentification-activee',
      { email: 'allowed@test.local' },
      {},
      { beforeSmtp: async () => false, onExcluded: 'skip', userId }
    );
    expect(result).toBeNull();
    expect(sendMail).not.toHaveBeenCalled();
    expect(await listEmailEvents()).toStrictEqual([]);
  });

  it('propagates SMTP errors even when excluded recipients may be skipped', async () => {
    const beforeSmtp = vi.fn().mockResolvedValue(true);
    sendMail.mockRejectedValueOnce(new Error('SMTP failure'));
    await expect(
      sendEmailTemplate(
        'auth.utilisateur.double-authentification-activee',
        { email: 'allowed@test.local' },
        {},
        { beforeSmtp, onExcluded: 'skip', userId }
      )
    ).rejects.toThrow('SMTP failure');
    expect(beforeSmtp).toHaveBeenCalledOnce();
    expect(await listEmailEvents()).toStrictEqual([]);
  });

  it('records nothing when the email could not be sent', async () => {
    sendMail.mockRejectedValue(new Error('SMTP failure'));

    await expect(
      sendEmailTemplate('auth.utilisateur.double-authentification-activee', { email: 'compte@example.fr', id: userId }, {}, { userId })
    ).rejects.toThrow('SMTP failure');
    expect(await listEmailEvents()).toStrictEqual([]);
  });
});

describe('recordEmailsSent', () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it('records one event per context and per template, listing every recipient', async () => {
    const daily = 'demands.gestionnaire.nouvelles-demandes-a-traiter-daily';
    const weekly = 'demands.gestionnaire.nouvelles-demandes-a-traiter-weekly';

    await recordEmailsSent([
      { emailType: daily, recipient: { id: userId, message_id: 'm1', type: 'user' }, trace: { demandId } },
      { emailType: daily, recipient: { id: otherUserId, message_id: 'm2', type: 'user' }, trace: { demandId } },
      { emailType: weekly, recipient: { id: otherUserId, message_id: 'm3', type: 'user' }, trace: { demandId } },
      { emailType: daily, recipient: { id: userId, message_id: 'm1', type: 'user' }, trace: { demandId: otherDemandId } },
    ]);

    expect(await listEmailEvents()).toStrictEqual([
      {
        author_id: null,
        context_id: demandId,
        context_type: 'demand',
        data: {
          email_label: emails[daily].label,
          email_type: daily,
          recipients: [
            { id: userId, message_id: 'm1', type: 'user' },
            { id: otherUserId, message_id: 'm2', type: 'user' },
          ],
        },
      },
      {
        author_id: null,
        context_id: demandId,
        context_type: 'demand',
        data: {
          email_label: emails[weekly].label,
          email_type: weekly,
          recipients: [{ id: otherUserId, message_id: 'm3', type: 'user' }],
        },
      },
      {
        author_id: null,
        context_id: otherDemandId,
        context_type: 'demand',
        data: { email_label: emails[daily].label, email_type: daily, recipients: [{ id: userId, message_id: 'm1', type: 'user' }] },
      },
    ]);
  });

  it('records nothing for an empty list', async () => {
    await recordEmailsSent([]);

    expect(await listEmailEvents()).toStrictEqual([]);
  });
});
