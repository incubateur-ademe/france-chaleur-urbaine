import type { User } from 'next-auth';
import { beforeEach, describe, expect, it } from 'vitest';

import { appRouter } from '@/modules/trpc/trpc.config';
import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedTableUser } from '@/tests/fixtures';
import { createMockContext, createTestCaller, testUsers, unauthorizedError } from '@/tests/trpc-helpers';

import { defaultUserPreferences } from '../constants';
import { getUserPreferences, updateUserPreferences } from './service';

type PermissionTestCase = {
  label: string;
  user: Partial<User> | null;
  allowed: boolean;
};

describe('usersRouter', () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  describe('users.getProfile', () => {
    const permissionTests: PermissionTestCase[] = [
      { allowed: false, label: 'refuse utilisateur non authentifié', user: null },
      { allowed: true, label: 'autorise professionnel', user: testUsers.professionnel },
      { allowed: true, label: 'autorise gestionnaire', user: testUsers.gestionnaire },
      { allowed: true, label: 'autorise admin', user: testUsers.admin },
    ];

    it.each(permissionTests)('$label', async ({ user, allowed }) => {
      const caller = createTestCaller(user);
      const callRoute = () => caller.users.getProfile();

      if (allowed) {
        // Permission passe mais l'utilisateur n'existe pas en DB -> NOT_FOUND
        await expect(callRoute).rejects.toMatchObject({ code: 'NOT_FOUND' });
      } else {
        await expect(callRoute).rejects.toMatchObject(unauthorizedError);
      }
    });
  });

  describe('notification scope during impersonation', () => {
    beforeEach(async () => {
      await seedTableUser([testUsers.admin]);
      await kdb
        .insertInto('user_permissions')
        .values({ resource_id: '42', type: 'reseau_de_chaleur', user_id: testUsers.admin.id })
        .execute();
    });

    it('uses the simulated permissions even when the admin has network access', async () => {
      const ctx = createMockContext({ ...testUsers.admin, role: 'gestionnaire' });
      const caller = appRouter.createCaller(ctx);
      const network = { resource_id: '1233', territory_codes: ['74258'], type: 'reseau_de_chaleur' as const };
      const territory = { renewable_access: 'write', resource_id: '74', type: 'departement' } as const;
      await expect(caller.users.getProfile()).resolves.toMatchObject({ notification_scope: 'network' });
      ctx.getPermissions = async () => [];
      await expect(caller.users.getProfile()).resolves.toMatchObject({ notification_scope: null });
      ctx.getPermissions = async () => [{ ...network, rcu_access: 'read' }, territory];
      await expect(caller.users.getProfile()).resolves.toMatchObject({ notification_scope: 'ccrt' });
      ctx.getPermissions = async () => [{ ...network, rcu_access: 'write' }, territory];
      await expect(caller.users.getProfile()).resolves.toMatchObject({ notification_scope: 'both' });
    });

    it('uses the simulated CCRT role for legacy territorial grants', async () => {
      const ctx = createMockContext({ ...testUsers.admin, role: 'ccrt' });
      ctx.getPermissions = async () => [{ resource_id: '74', type: 'departement' }];
      await expect(appRouter.createCaller(ctx).users.getProfile()).resolves.toMatchObject({ notification_scope: 'ccrt' });
    });
  });

  describe('users.updateProfile', () => {
    const permissionTests: PermissionTestCase[] = [
      { allowed: false, label: 'refuse utilisateur non authentifié', user: null },
      { allowed: true, label: 'autorise professionnel', user: testUsers.professionnel },
      { allowed: true, label: 'autorise gestionnaire', user: testUsers.gestionnaire },
      { allowed: true, label: 'autorise admin', user: testUsers.admin },
    ];

    it.each(permissionTests)('$label', async ({ user, allowed }) => {
      const caller = createTestCaller(user);
      const callRoute = () =>
        caller.users.updateProfile({
          first_name: 'Test',
          last_name: 'User',
          phone: null,
          structure_name: '',
          structure_other: '',
        });

      if (allowed) {
        // Permission passe mais l'utilisateur n'existe pas en DB -> INTERNAL_SERVER_ERROR
        await expect(callRoute).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
      } else {
        await expect(callRoute).rejects.toMatchObject(unauthorizedError);
      }
    });
  });

  describe('user preferences', () => {
    beforeEach(async () => {
      await seedTableUser([testUsers.ccrt]);
    });

    it('reads and updates CCRT preferences through the authenticated routes', async () => {
      await expect(createTestCaller(null).users.getPreferences()).rejects.toMatchObject(unauthorizedError);
      await expect(createTestCaller(null).users.updatePreferences({ email_signature: 'Signature' })).rejects.toMatchObject(
        unauthorizedError
      );
      await expect(createTestCaller(testUsers.ccrt).users.getPreferences()).resolves.toStrictEqual(defaultUserPreferences);
      await expect(createTestCaller(testUsers.ccrt).users.updatePreferences({ email_signature: 'Signature' })).resolves.toStrictEqual({
        ...defaultUserPreferences,
        email_signature: 'Signature',
      });
    });

    it('preserves both changes when the signature and notifications are updated concurrently', async () => {
      await Promise.all([
        updateUserPreferences(testUsers.ccrt.id, { email_signature: 'Conseiller CCRT' }),
        updateUserPreferences(testUsers.ccrt.id, { notifications: { pending_demands_reminder: false } }),
      ]);
      await expect(getUserPreferences(testUsers.ccrt.id)).resolves.toStrictEqual({
        email_signature: 'Conseiller CCRT',
        notifications: { ...defaultUserPreferences.notifications, pending_demands_reminder: false },
      });
    });

    it('rolls back preferences and their audit event with the caller transaction', async () => {
      const failure = new Error('Caller transaction failed');
      await expect(
        kdb.transaction().execute(async (transaction) => {
          await updateUserPreferences(testUsers.ccrt.id, { email_signature: 'Signature' }, transaction);
          throw failure;
        })
      ).rejects.toThrow(failure);
      await expect(getUserPreferences(testUsers.ccrt.id)).resolves.toStrictEqual(defaultUserPreferences);
      const events = await kdb.selectFrom('events').select('id').where('type', '=', 'user_preferences_updated').execute();
      expect(events).toStrictEqual([]);
    });
  });
});
