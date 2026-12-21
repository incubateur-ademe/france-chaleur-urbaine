import type { User } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EventType } from '@/modules/events/constants';
import { serverConfig } from '@/server/config';
import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedTableUser } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller, forbiddenError, type TestCaseBoolean, testUsers } from '@/tests/trpc-helpers';

import { blockEmailFromDeliveryEvent, collectEmailDeliveryFailures } from './deliverability-service';

vi.mock('./scaleway-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./scaleway-client')>()),
  isScalewayConfigured: vi.fn(() => true),
  listEmailEvents: vi.fn().mockResolvedValue([]),
  listPermanentEmailFailures: vi.fn().mockResolvedValue([]),
  unblockContact: vi.fn().mockResolvedValue(true),
}));

import { isScalewayConfigured, listPermanentEmailFailures, unblockContact } from './scaleway-client';

const blockedUserId = uuid(300);
const blockedUserEmail = `blocked-${blockedUserId}@test.local`;
// Scaleway timestamps are RFC 3339: a Z suffix means UTC.
const scalewayBlockedAt = '2026-09-01T12:00:00.000Z';
const blockedAt = new Date(scalewayBlockedAt);

let eventNumber = 900;
const blockContact = (email: string) =>
  blockEmailFromDeliveryEvent({ createdAt: blockedAt, email, id: uuid(eventNumber++), reason: 'mailbox_not_found' });

const adminOnly: TestCaseBoolean<Partial<User> | null>[] = [
  { expectedOutput: false, input: null },
  { expectedOutput: false, input: testUsers.professionnel },
  { expectedOutput: false, input: testUsers.gestionnaire },
  { expectedOutput: false, input: testUsers.collectivite },
  { expectedOutput: false, input: testUsers.alec },
  { expectedOutput: false, input: testUsers.ccrt },
  { expectedOutput: true, input: testUsers.admin },
];

function testPermissions(
  permissions: TestCaseBoolean<Partial<User> | null>[],
  callRoute: (user: Partial<User> | null) => () => Promise<unknown>
) {
  permissions.forEach(({ input: user, expectedOutput: allowed }) => {
    it(`${allowed ? 'autorise' : 'refuse'} ${user?.role ?? 'non authentifié'}`, async () => {
      if (allowed) {
        await callRoute(user)();
      } else {
        await expect(callRoute(user)).rejects.toMatchObject(forbiddenError);
      }
    });
  });
}

const listEvents = (type: EventType) =>
  kdb
    .selectFrom('events')
    .select(['type', 'context_type', 'context_id', 'author_id', 'data', 'created_at'])
    .where('type', '=', type)
    .execute();

describe('email.deliverability', () => {
  beforeEach(async () => {
    await cleanDatabase();
    // The admin must exist: unblock events reference their author (FK on events.author_id).
    await seedTableUser([{ email: blockedUserEmail, id: blockedUserId }, { ...testUsers.admin }]);
    serverConfig.SCW_DEFAULT_PROJECT_ID = uuid(1);
    serverConfig.SCW_TEM_DOMAIN_ID = uuid(2);
    serverConfig.SCW_TEM_ALLOW_WRITES = false;
  });

  describe('permissions', () => {
    describe('getSettings', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.getSettings());
    });
    describe('getLastSyncAt', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.getLastSyncAt());
    });
    describe('sync', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.sync());
    });
    describe('listBlockedContacts', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.listBlockedContacts());
    });
    describe('getEmailDeliverability', () => {
      testPermissions(
        adminOnly,
        (user) => () => createTestCaller(user).email.deliverability.getEmailDeliverability({ email: blockedUserEmail })
      );
    });
    describe('listEmailEvents', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.listEmailEvents({ email: blockedUserEmail }));
    });
    describe('unblockContact', () => {
      // Only the refusals: the admin path is covered below (it depends on the writes flag).
      testPermissions(
        adminOnly.filter((testCase) => !testCase.expectedOutput),
        (user) => () => createTestCaller(user).email.deliverability.unblockContact({ email: blockedUserEmail })
      );
    });
  });

  describe('listBlockedContacts', () => {
    it('lists each blocked address with its account state (active, deactivated, none) and its demands', async () => {
      const deactivatedEmail = `deactivated-${uuid(60)}@test.local`;
      await seedTableUser([{ active: false, email: deactivatedEmail, id: uuid(60) }]);
      const blockedAt = new Date('2026-10-01T10:00:00Z');
      await kdb
        .insertInto('email_blocked_contacts')
        .values([
          { blocked_at: blockedAt, email: blockedUserEmail, reason_code: 'mailbox_not_found' },
          { blocked_at: blockedAt, email: deactivatedEmail, reason_code: 'manual' },
          { blocked_at: blockedAt, email: 'nobody@test.local', reason_code: 'mailbox_not_found' },
        ])
        .execute();
      await kdb
        .insertInto('demands')
        .values({ id: uuid(61), legacy_values: JSON.stringify({ Mail: 'NOBODY@test.local' }) })
        .execute();

      const contacts = await createTestCaller(testUsers.admin).email.deliverability.listBlockedContacts();

      expect(
        contacts.map(({ synced_at: _syncedAt, ...contact }) => contact).sort((left, right) => left.email.localeCompare(right.email))
      ).toStrictEqual([
        {
          blocked_at: blockedAt,
          demands_count: 0,
          email: blockedUserEmail,
          reason_code: 'mailbox_not_found',
          user_active: true,
          user_id: blockedUserId,
        },
        {
          blocked_at: blockedAt,
          demands_count: 0,
          email: deactivatedEmail,
          reason_code: 'manual',
          user_active: false,
          user_id: uuid(60),
        },
        {
          blocked_at: blockedAt,
          demands_count: 1,
          email: 'nobody@test.local',
          reason_code: 'mailbox_not_found',
          user_active: null,
          user_id: null,
        },
      ]);
    });
  });

  describe('delivery event exclusions', () => {
    it('blocks immediately and permanently and traces the account and demand', async () => {
      await kdb
        .insertInto('demands')
        .values({ id: uuid(61), legacy_values: JSON.stringify({ Mail: blockedUserEmail.toUpperCase() }) })
        .execute();
      await blockContact(blockedUserEmail.toUpperCase());
      expect(await kdb.selectFrom('email_blocked_contacts').select(['email', 'reason_code', 'blocked_at']).execute()).toStrictEqual([
        { blocked_at: blockedAt, email: blockedUserEmail, reason_code: 'mailbox_not_found' },
      ]);
      expect(await listEvents('user_email_blocked')).toStrictEqual([
        {
          author_id: null,
          context_id: blockedUserId,
          context_type: 'user',
          created_at: blockedAt,
          data: { email: blockedUserEmail, reason_code: 'mailbox_not_found' },
          type: 'user_email_blocked',
        },
      ]);
      expect(await listEvents('demand_email_blocked')).toHaveLength(1);
    });

    it('deduplicates concurrent deliveries and does not restore an admin-unblocked address on retry', async () => {
      const event = { createdAt: blockedAt, email: blockedUserEmail, id: uuid(9000), reason: 'hardBounce' };
      await Promise.all([blockEmailFromDeliveryEvent(event), blockEmailFromDeliveryEvent(event)]);
      expect(await listEvents('user_email_blocked')).toHaveLength(1);
      serverConfig.SCW_TEM_ALLOW_WRITES = true;
      await createTestCaller(testUsers.admin).email.deliverability.unblockContact({ email: blockedUserEmail });
      await blockEmailFromDeliveryEvent(event);
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([]);
    });

    it('persists exclusions and failure receipts for recipients without an account', async () => {
      await blockContact('nobody@test.local');
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([{ email: 'nobody@test.local' }]);
      expect(await kdb.selectFrom('email_delivery_events').select('id').execute()).toHaveLength(1);
    });

    it('does not duplicate audit events or replace the first reason for an already excluded address', async () => {
      await blockContact(blockedUserEmail);
      await blockEmailFromDeliveryEvent({ createdAt: new Date(), email: blockedUserEmail, id: uuid(9001), reason: 'hardBounce' });
      expect(await listEvents('user_email_blocked')).toHaveLength(1);
      expect(await kdb.selectFrom('email_blocked_contacts').select('reason_code').execute()).toStrictEqual([
        { reason_code: 'mailbox_not_found' },
      ]);
    });
  });

  describe('collectEmailDeliveryFailures', () => {
    it('records a successful empty collection for both manual and cron runs', async () => {
      expect(await createTestCaller(testUsers.admin).email.deliverability.getLastSyncAt()).toBeNull();
      expect(await createTestCaller(testUsers.admin).email.deliverability.sync()).toStrictEqual({ processed: 0, skipped: false });
      const manualSyncAt = await createTestCaller(testUsers.admin).email.deliverability.getLastSyncAt();
      expect(manualSyncAt).toBeInstanceOf(Date);
      await collectEmailDeliveryFailures();
      const collections = await kdb
        .selectFrom('events')
        .select(['created_at', 'data'])
        .where('type', '=', 'email_delivery_collected')
        .orderBy('created_at', 'desc')
        .execute();
      expect(collections).toHaveLength(2);
      expect(collections.map((collection) => collection.data)).toStrictEqual([{ processed: 0 }, { processed: 0 }]);
      expect(await createTestCaller(testUsers.admin).email.deliverability.getLastSyncAt()).toStrictEqual(collections[0].created_at);
    });

    it('preserves the last success when the API fails or configuration is missing', async () => {
      await createTestCaller(testUsers.admin).email.deliverability.sync();
      const lastSyncAt = await createTestCaller(testUsers.admin).email.deliverability.getLastSyncAt();
      vi.mocked(listPermanentEmailFailures).mockRejectedValueOnce(new Error('API unavailable'));
      await expect(createTestCaller(testUsers.admin).email.deliverability.sync()).rejects.toThrow('API unavailable');
      vi.mocked(isScalewayConfigured).mockReturnValueOnce(false);
      await expect(createTestCaller(testUsers.admin).email.deliverability.sync()).rejects.toThrow('Scaleway TEM n’est pas configuré');
      expect(await createTestCaller(testUsers.admin).email.deliverability.getLastSyncAt()).toStrictEqual(lastSyncAt);
      expect(await listEvents('email_delivery_collected')).toHaveLength(1);
    });

    it('permanently excludes a detected failure and preserves it when it disappears from the provider history', async () => {
      vi.mocked(listPermanentEmailFailures).mockResolvedValueOnce([
        { createdAt: blockedAt, email: blockedUserEmail, id: uuid(9100), reason: 'hardBounce' },
      ]);
      expect(await collectEmailDeliveryFailures()).toStrictEqual({ processed: 1, skipped: false });
      vi.mocked(listPermanentEmailFailures).mockResolvedValueOnce([]);
      expect(await collectEmailDeliveryFailures()).toStrictEqual({ processed: 0, skipped: false });
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([{ email: blockedUserEmail }]);
      expect(await listEvents('user_email_blocked')).toHaveLength(1);
    });

    it('does not re-exclude an explicitly unblocked address on the next poll', async () => {
      const failure = { createdAt: blockedAt, email: blockedUserEmail, id: uuid(9101), reason: 'hardBounce' };
      vi.mocked(listPermanentEmailFailures).mockResolvedValueOnce([failure]);
      await collectEmailDeliveryFailures();
      serverConfig.SCW_TEM_ALLOW_WRITES = true;
      await createTestCaller(testUsers.admin).email.deliverability.unblockContact({ email: blockedUserEmail });
      vi.mocked(listPermanentEmailFailures).mockResolvedValueOnce([failure]);
      await collectEmailDeliveryFailures();
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([]);
    });

    it('keeps existing exclusions when the API fails and retries on a later run', async () => {
      await blockContact(blockedUserEmail);
      vi.mocked(listPermanentEmailFailures).mockRejectedValueOnce(new Error('API unavailable'));
      await expect(collectEmailDeliveryFailures()).rejects.toThrow('API unavailable');
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([{ email: blockedUserEmail }]);
      vi.mocked(listPermanentEmailFailures).mockResolvedValueOnce([
        { createdAt: blockedAt, email: 'another@test.local', id: uuid(9102), reason: 'spam' },
      ]);
      await collectEmailDeliveryFailures();
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').orderBy('email').execute()).toStrictEqual([
        { email: 'another@test.local' },
        { email: blockedUserEmail },
      ]);
    });

    it('skips collection without the TEM API configuration', async () => {
      vi.mocked(isScalewayConfigured).mockReturnValueOnce(false);
      expect(await collectEmailDeliveryFailures()).toStrictEqual({ processed: 0, skipped: true });
      expect(listPermanentEmailFailures).not.toHaveBeenCalled();
    });
  });

  describe('getEmailDeliverability', () => {
    it('returns the blocked status of an address (case-insensitive match)', async () => {
      await blockContact(blockedUserEmail);

      const result = await createTestCaller(testUsers.admin).email.deliverability.getEmailDeliverability({
        email: blockedUserEmail.toUpperCase(),
      });

      expect(result).toMatchObject({
        blocked: { blocked_at: blockedAt, reason_code: 'mailbox_not_found' },
        configured: true,
        writesEnabled: false,
      });
    });
  });

  describe('unblockContact', () => {
    it('refuses when Scaleway writes are disabled on this instance', async () => {
      const callRoute = () => createTestCaller(testUsers.admin).email.deliverability.unblockContact({ email: blockedUserEmail });

      await expect(callRoute).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(unblockContact).not.toHaveBeenCalled();
    });

    it('keeps the local exclusion when provider unblocking fails', async () => {
      await blockContact(blockedUserEmail);
      serverConfig.SCW_TEM_ALLOW_WRITES = true;
      vi.mocked(unblockContact).mockRejectedValueOnce(new Error('Provider unavailable'));
      await expect(createTestCaller(testUsers.admin).email.deliverability.unblockContact({ email: blockedUserEmail })).rejects.toThrow(
        'Provider unavailable'
      );
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([{ email: blockedUserEmail }]);
      expect(await listEvents('user_email_unblocked')).toStrictEqual([]);
    });

    it('allows local-only unblocking when the provider API is not configured', async () => {
      await blockContact(blockedUserEmail);
      vi.mocked(isScalewayConfigured).mockReturnValueOnce(false).mockReturnValueOnce(false);
      expect(await createTestCaller(testUsers.admin).email.deliverability.unblockContact({ email: blockedUserEmail })).toStrictEqual({
        wasBlocked: true,
      });
      expect(unblockContact).not.toHaveBeenCalled();
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([]);
    });

    it('unblocks at Scaleway, removes the local exclusion and traces an admin unblock event', async () => {
      await blockContact(blockedUserEmail);
      serverConfig.SCW_TEM_ALLOW_WRITES = true;

      const result = await createTestCaller(testUsers.admin).email.deliverability.unblockContact({ email: blockedUserEmail });

      expect(result).toStrictEqual({ wasBlocked: true });
      expect(unblockContact).toHaveBeenCalledWith(blockedUserEmail);
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([]);
      expect(await listEvents('user_email_unblocked')).toMatchObject([
        {
          author_id: testUsers.admin.id,
          context_id: blockedUserId,
          context_type: 'user',
          data: { email: blockedUserEmail, source: 'admin' },
        },
      ]);
    });
  });
});
