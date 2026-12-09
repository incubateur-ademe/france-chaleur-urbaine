import type { User } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { serverConfig } from '@/server/config';
import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedTableUser } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller, forbiddenError, type TestCaseBoolean, testUsers } from '@/tests/trpc-helpers';

import type { ScalewayBlockedContact } from './scaleway-client';

vi.mock('./scaleway-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./scaleway-client')>()),
  isScalewayConfigured: vi.fn(() => true),
  listAllBlockedContacts: vi.fn().mockResolvedValue([]),
  listEmailEvents: vi.fn().mockResolvedValue([]),
  unblockContact: vi.fn().mockResolvedValue(true),
}));

import { listAllBlockedContacts, unblockContact } from './scaleway-client';

const blockedUserId = uuid(300);
const blockedUserEmail = `blocked-${blockedUserId}@test.local`;
// Scaleway timestamps are RFC 3339: a Z suffix means UTC.
const scalewayBlockedAt = '2026-09-01T12:00:00.000Z';
const blockedAt = new Date(scalewayBlockedAt);

const scalewayContact = (email: string, overrides: Partial<ScalewayBlockedContact> = {}): ScalewayBlockedContact => ({
  blockedAt: scalewayBlockedAt,
  email,
  reason: { code: 'mailbox_not_found' },
  ...overrides,
});

const adminOnly: TestCaseBoolean<Partial<User> | null>[] = [
  { expectedOutput: false, input: null },
  { expectedOutput: false, input: testUsers.particulier },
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
        await expect(callRoute(user)()).resolves.toBeDefined();
      } else {
        await expect(callRoute(user)).rejects.toMatchObject(forbiddenError);
      }
    });
  });
}

const listEvents = (type: string) =>
  kdb
    .selectFrom('events')
    .select(['type', 'context_type', 'context_id', 'author_id', 'data', 'created_at'])
    .where('type', '=', type as any)
    .execute();

describe('email.deliverability', () => {
  beforeEach(async () => {
    await cleanDatabase();
    // The admin must exist: unblock events reference their author (FK on events.author_id).
    await seedTableUser([{ email: blockedUserEmail, id: blockedUserId }, { ...testUsers.admin }]);
    vi.mocked(listAllBlockedContacts).mockResolvedValue([]);
    serverConfig.SCW_TEM_ALLOW_WRITES = false;
  });

  describe('permissions', () => {
    describe('getSettings', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.getSettings());
    });
    describe('listBlockedContacts', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.listBlockedContacts());
    });
    describe('syncBlockedContacts', () => {
      testPermissions(adminOnly, (user) => () => createTestCaller(user).email.deliverability.syncBlockedContacts());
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

  describe('syncBlockedContacts', () => {
    it('mirrors the Scaleway blocklist and traces a blocked event dated with the Scaleway date on the matching account', async () => {
      vi.mocked(listAllBlockedContacts).mockResolvedValue([scalewayContact(blockedUserEmail)]);

      const result = await createTestCaller(testUsers.admin).email.deliverability.syncBlockedContacts();

      expect(result).toStrictEqual({ added: 1, removed: 0, skipped: false, total: 1 });
      const rows = await kdb.selectFrom('email_blocked_contacts').select(['email', 'reason_code', 'blocked_at']).execute();
      expect(rows).toStrictEqual([{ blocked_at: blockedAt, email: blockedUserEmail, reason_code: 'mailbox_not_found' }]);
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
    });

    it('is replayable: a second sync with the same list creates no duplicate event', async () => {
      vi.mocked(listAllBlockedContacts).mockResolvedValue([scalewayContact(blockedUserEmail)]);
      const caller = createTestCaller(testUsers.admin);

      await caller.email.deliverability.syncBlockedContacts();
      const result = await caller.email.deliverability.syncBlockedContacts();

      expect(result).toStrictEqual({ added: 0, removed: 0, skipped: false, total: 1 });
      expect(await listEvents('user_email_blocked')).toHaveLength(1);
    });

    it('removes contacts unblocked outside FCU and traces an external unblock event', async () => {
      vi.mocked(listAllBlockedContacts).mockResolvedValue([scalewayContact(blockedUserEmail)]);
      const caller = createTestCaller(testUsers.admin);
      await caller.email.deliverability.syncBlockedContacts();

      vi.mocked(listAllBlockedContacts).mockResolvedValue([]);
      const result = await caller.email.deliverability.syncBlockedContacts();

      expect(result).toStrictEqual({ added: 0, removed: 1, skipped: false, total: 0 });
      expect(await kdb.selectFrom('email_blocked_contacts').select('email').execute()).toStrictEqual([]);
      expect(await listEvents('user_email_unblocked')).toMatchObject([
        { author_id: null, context_id: blockedUserId, context_type: 'user', data: { email: blockedUserEmail, source: 'external' } },
      ]);
    });
  });

  describe('getEmailDeliverability', () => {
    it('returns the blocked status of an address (case-insensitive match)', async () => {
      vi.mocked(listAllBlockedContacts).mockResolvedValue([scalewayContact(blockedUserEmail)]);
      await createTestCaller(testUsers.admin).email.deliverability.syncBlockedContacts();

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

    it('unblocks at Scaleway, removes the mirror row and traces an admin unblock event', async () => {
      vi.mocked(listAllBlockedContacts).mockResolvedValue([scalewayContact(blockedUserEmail)]);
      await createTestCaller(testUsers.admin).email.deliverability.syncBlockedContacts();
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
