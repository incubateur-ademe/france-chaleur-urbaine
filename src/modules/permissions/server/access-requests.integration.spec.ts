import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { activateUser, register } from '@/modules/auth/server/service';
import { sendEmailTemplate } from '@/modules/email';
import { kdb } from '@/server/db/kysely';
import {
  cleanDatabase,
  createPolygonGeometry,
  seedCommune,
  seedProEligibilityTestsAddress,
  seedReseauDeChaleur,
  seedTableUser,
} from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller, testUsers } from '@/tests/trpc-helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { getUserPermissions } from './service';

vi.mock('@/modules/ademe-connect/server/client', () => ({ createContact: vi.fn().mockResolvedValue(null), updateContact: vi.fn() }));
vi.mock('@/modules/security/server/pwned-passwords', () => ({ ensurePasswordNotPwned: vi.fn() }));
vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue(true) }));

const admin = createTestCaller(testUsers.admin);
const professional = createTestCaller(testUsers.professionnel);
const manager = createTestCaller(testUsers.gestionnaire);
const scope = { rcu_access: 'write', renewable_access: 'none', resource_id: '21', type: 'reseau_de_chaleur' } as const;
const second = { ...scope, rcu_access: 'read', resource_id: '22' } as const;
const queue = () => admin.permissions.access.queue();
afterEach(() => vi.unstubAllEnvs());
beforeEach(async () => {
  vi.stubEnv('NEXTAUTH_SECRET', 'vitest-rcu-invitation');
  vi.clearAllMocks();
  await cleanDatabase();
  await seedTableUser([testUsers.admin, testUsers.professionnel, testUsers.gestionnaire, testUsers.collectivite]);
  for (const id of [21, 22]) {
    await seedReseauDeChaleur({ id_fcu: id, nom_reseau: `Réseau ${id}`, ouvert_aux_raccordements: true });
  }
  await kdb
    .insertInto('user_permissions')
    .values({ ...scope, user_id: testUsers.gestionnaire.id })
    .execute();
});
describe('network notes', () => {
  it('shares notes between managers with write access and admins only', async () => {
    const notes = manager.permissions.access.notes;
    await notes.add({ ...scope, body: '  Suivi  ' });
    await admin.permissions.access.notes.add({ ...scope, body: 'Accord' });
    expect(await notes.list(scope)).toMatchObject([{ body: 'Accord' }, { body: 'Suivi' }]);
    expect(await admin.permissions.access.notes.list(second)).toEqual([]);
    await expect(notes.list(second)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(notes.list({ ...scope, type: 'reseau_en_construction' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    for (const body of ['   ', 'a'.repeat(251)]) {
      await expect(notes.add({ ...scope, body })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    await kdb
      .insertInto('user_permissions')
      .values({ ...scope, user_id: testUsers.collectivite.id })
      .execute();
    const local = createTestCaller(testUsers.collectivite).permissions.access.notes;
    await expect(local.list(scope)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(local.add({ ...scope, body: 'Test' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await manager.permissions.access.withdraw(scope);
    await expect(notes.list(scope)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await admin.permissions.access.notes.list(scope)).toHaveLength(2);
  });
  it('shares the entire network history with sector managers but denies readers', async () => {
    const notes = manager.permissions.access.notes;
    await admin.permissions.access.notes.add({ ...scope, body: 'Réseau' });
    await kdb
      .updateTable('user_permissions')
      .set({ territory_codes: ['75056'] })
      .where('user_id', '=', testUsers.gestionnaire.id)
      .execute();
    expect(await notes.list(scope)).toMatchObject([{ body: 'Réseau' }]);
    await notes.add({ ...scope, body: 'Secteur' });
    expect(await admin.permissions.access.notes.list(scope)).toHaveLength(2);
    await expect(manager.permissions.access.proposeOpening({ ...scope, open: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await kdb.updateTable('user_permissions').set({ rcu_access: 'read' }).where('user_id', '=', testUsers.gestionnaire.id).execute();
    await expect(notes.list(scope)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(notes.add({ ...scope, body: 'Test' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
describe('access reviews', () => {
  it('separates account activation from approval and grants mixed rights on the last decision', async () => {
    const email = 'collectivite@example.org';
    const userId = await register({
      accept_cgu: true,
      accessRequest: { comment: 'Réseaux délégués', scopes: [scope, second] },
      email,
      first_name: 'Camille',
      last_name: 'Martin',
      password: 'a-long-enough-password',
      role: 'professionnel',
      structure_type: 'collectivite',
    });
    const [{ id, kind }] = await queue();
    expect(kind).toBe('registration');
    const { activation_token } = await kdb
      .selectFrom('users')
      .select('activation_token')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    await activateUser(activation_token!);
    await admin.permissions.access.review({ approve: true, id, index: 0 });
    expect(await getUserPermissions(userId)).toStrictEqual([]);
    expect(await queue()).toHaveLength(1);
    await admin.permissions.access.review({ approve: true, id, index: 1 });
    expect(await queue()).toStrictEqual([]);
    expect(await kdb.selectFrom('users').select(['role', 'status']).where('id', '=', userId).executeTakeFirstOrThrow()).toStrictEqual({
      role: 'collectivite',
      status: 'valid',
    });
    for (const network of [21, 22]) {
      const demand = await kdb
        .insertInto('demands')
        .values({ legacy_values: JSON.stringify({}), network_id: network, network_type: scope.type, validated: true })
        .returning('id')
        .executeTakeFirstOrThrow();
      await seedProEligibilityTestsAddress({ demand_id: demand.id, source_address: 'Lyon' });
    }
    const caller = createTestCaller({ email, id: userId, role: 'collectivite' });
    const rows = await caller.demands.gestionnaire.list();
    expect(rows.map((row) => [row.network_id, row.is_responsible]).sort()).toStrictEqual([
      [21, true],
      [22, false],
    ]);
    expect(await caller.demands.dashboard()).toMatchObject({ canManageNetworks: true, groups: { 'a-traiter': 2, all: rows.length } });
    expect(sendEmailTemplate).toHaveBeenCalledTimes(2);
  });
  it('hides personal requests and their count from engineering firms', async () => {
    const firm = createTestCaller({ ...testUsers.professionnel, structure_type: 'bureau_etudes' });
    await expect(firm.demands.user.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await firm.demands.dashboard()).toStrictEqual({});
    expect(await createTestCaller({ ...testUsers.professionnel, structure_type: 'bailleur_social' }).demands.user.list()).toStrictEqual([]);
  });
  it('accounts for inherited organization rights before warning the last manager', async () => {
    const id = uuid(901);
    await kdb.insertInto('organizations').values({ id, name: 'Opérateur' }).execute();
    await kdb.updateTable('reseaux_de_chaleur').set({ organization_id: id }).where('id_fcu', '=', 21).execute();
    await kdb
      .insertInto('user_permissions')
      .values({ resource_id: id, type: 'organization', user_id: testUsers.collectivite.id })
      .execute();
    expect((await manager.permissions.perimeter())[0].network?.last).toBe(false);
  });
  it('warns when the only other responder covers just one sector', async () => {
    await kdb
      .insertInto('user_permissions')
      .values({ ...scope, territory_codes: ['93001'], user_id: testUsers.collectivite.id })
      .execute();
    expect((await manager.permissions.perimeter())[0].network?.last).toBe(true);
    await kdb.updateTable('user_permissions').set({ territory_codes: null }).where('user_id', '=', testUsers.collectivite.id).execute();
    expect((await manager.permissions.perimeter())[0].network?.last).toBe(false);
  });
  it.each(['read', 'write'] as const)('suggests a %s territorial contact only with matching response rights', async (rcu_access) => {
    await seedCommune({ geom: createPolygonGeometry(2.39, 48.91, 1110), insee_com: '93001', nom: 'Aubervilliers' });
    const territory = { ...scope, resource_id: '93001', type: 'commune' } as const;
    const contact = { email: testUsers.professionnel.email, first_name: 'Jean', last_name: 'Martin' };
    const refer = () => manager.permissions.access.refer({ ...territory, contact, rcu_access });
    await expect(refer()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await kdb
      .insertInto('user_permissions')
      .values({ ...territory, user_id: testUsers.gestionnaire.id })
      .execute();
    await refer();
    const [{ id }] = await queue();
    await admin.permissions.access.review({ approve: true, id });
    expect(await getUserPermissions(testUsers.professionnel.id)).toStrictEqual([{ ...territory, rcu_access }]);
    expect(sendEmailTemplate).toHaveBeenCalledWith(
      'auth.utilisateur.perimetre',
      expect.objectContaining({ email: contact.email }),
      expect.objectContaining({ token: undefined }),
      expect.anything()
    );
  });

  it.each(['bureau_etudes', 'bailleur_social'] as const)('keeps %s scoped to their own demands', async (structure_type) => {
    await kdb.updateTable('users').set({ structure_type }).where('id', '=', testUsers.professionnel.id).execute();
    await expect(professional.permissions.access.submit({ scopes: [scope] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(professional.demands.gestionnaire.list()).rejects.toThrow();
    expect(await queue()).toEqual([]);
  });
  it('keeps the approved rights after an SMTP failure and retries only delivery', async () => {
    await professional.permissions.access.submit({ scopes: [second] });
    const [{ id }] = await queue();
    vi.mocked(sendEmailTemplate).mockRejectedValueOnce(new Error('SMTP failure'));
    await expect(admin.permissions.access.review({ approve: true, id })).rejects.toThrow('SMTP failure');
    expect((await queue())[0].completed_at).toBeTruthy();
    expect(await getUserPermissions(testUsers.professionnel.id)).toEqual([second]);
    await admin.permissions.access.review({ approve: true, id });
    expect(await queue()).toEqual([]);
    expect(await getUserPermissions(testUsers.professionnel.id)).toEqual([second]);
    expect(sendEmailTemplate).toHaveBeenCalledTimes(2);
  });
  it('publishes the new opening status only after admin approval', async () => {
    await kdb.updateTable('users').set({ first_name: 'Jeanne', last_name: 'Martin' }).where('id', '=', testUsers.gestionnaire.id).execute();
    const isOpen = async () =>
      (await kdb.selectFrom('reseaux_de_chaleur').select('ouvert_aux_raccordements').where('id_fcu', '=', 21).executeTakeFirstOrThrow())
        .ouvert_aux_raccordements;
    await manager.permissions.access.proposeOpening({ ...scope, open: false });
    expect(await isOpen()).toBe(true);
    const { id } = await kdb.selectFrom('network_change_requests').select('id').where('network_id', '=', 21).executeTakeFirstOrThrow();
    await expect(manager.networkChangeRequests.admin.accept({ id })).rejects.toThrow();
    await admin.networkChangeRequests.admin.accept({ id, included: ['ouvertAuxRaccordements'] });
    expect(await isOpen()).toBe(false);
  });
  it('shows the last direct manager and rejects opening changes from readers', async () => {
    const [row] = await manager.permissions.perimeter();
    expect(row.network).toMatchObject({ emails: [testUsers.gestionnaire.email], last: true, writable: true });
    await kdb.updateTable('user_permissions').set({ rcu_access: 'read' }).where('user_id', '=', testUsers.gestionnaire.id).execute();
    await expect(manager.permissions.access.proposeOpening({ ...scope, open: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(manager.permissions.access.withdraw(scope)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('grants nothing until the last decision and preserves prior refusals', async () => {
    await professional.permissions.access.submit({ scopes: [scope, second] });
    const [{ id }] = await queue();
    await expect(professional.permissions.access.review({ approve: true, id })).rejects.toThrow();
    await admin.permissions.access.review({ approve: false, id, index: 0 });
    expect(await getUserPermissions(testUsers.professionnel.id)).toEqual([]);
    expect(sendEmailTemplate).not.toHaveBeenCalled();
    await Promise.all([admin.permissions.access.review({ approve: true, id }), admin.permissions.access.review({ approve: true, id })]);
    expect(await queue()).toEqual([]);
    expect(await getUserPermissions(testUsers.professionnel.id)).toEqual([second]);
    expect(sendEmailTemplate).toHaveBeenCalledTimes(1);
  });
  it.each(['read', 'write'] as const)('requires direct write permission and grants %s only on approval', async (access) => {
    const contact = { email: 'referent@example.org', first_name: 'Jean', last_name: 'Martin' };
    await expect(manager.permissions.access.refer({ ...second, contact })).rejects.toThrow();
    const requested = { ...scope, rcu_access: access };
    await manager.permissions.access.refer({ ...requested, contact });
    expect(await manager.permissions.access.suggestedReferrals()).toMatchObject([{ name: 'Jean Martin' }]);
    expect(await admin.permissions.access.suggestedReferrals()).toEqual([]);
    const [{ id }] = await queue();
    const find = () => kdb.selectFrom('users').selectAll().where('email', '=', contact.email).executeTakeFirst();
    expect(await find()).toBeUndefined();
    await admin.permissions.access.review({ approve: true, id });
    const invited = await find();
    expect(invited).toMatchObject({ role: 'gestionnaire', status: 'pending_email_confirmation' });
    expect(await getUserPermissions(invited!.id)).toStrictEqual([requested]);
    expect(sendEmailTemplate).toHaveBeenCalledWith(
      'auth.utilisateur.perimetre',
      expect.objectContaining({ email: contact.email }),
      expect.objectContaining({ token: expect.any(String) }),
      expect.anything()
    );
  });
  it('removes only the caller’s network permission', async () => {
    await kdb
      .insertInto('user_permissions')
      .values({ ...scope, user_id: testUsers.collectivite.id })
      .execute();
    await manager.permissions.access.withdraw(scope);
    expect(await getUserPermissions(testUsers.gestionnaire.id)).toEqual([]);
    expect(await getUserPermissions(testUsers.collectivite.id)).toEqual([scope]);
  });
  it('keeps pending demands without city or coordinates visible to admins only', async () => {
    const id = uuid(889);
    await kdb
      .insertInto('demands')
      .values({
        id,
        legacy_values: JSON.stringify({ Adresse: 'Adresse à vérifier' }),
        network_id: 21,
        network_type: scope.type,
        validated: false,
      })
      .execute();
    await seedProEligibilityTestsAddress({ demand_id: id, source_address: 'Lyon' });
    expect((await admin.demands.admin.list()).items).toMatchObject([{ id, validated: false }]);
    expect(await admin.demands.dashboard()).toStrictEqual({ requests: 0, toValidate: 1 });
    expect(await manager.demands.gestionnaire.list()).toEqual([]);
  });
  it('keeps closed requests in the personal history but excludes them from the dashboard count', async () => {
    const id = uuid(887);
    await kdb
      .insertInto('demands')
      .values({ id, legacy_values: JSON.stringify({ Status: DEMANDE_STATUS.DONE }), user_id: testUsers.professionnel.id, validated: true })
      .execute();
    await seedProEligibilityTestsAddress({ demand_id: id, source_address: 'Lyon' });
    expect(await professional.demands.dashboard()).toStrictEqual({ own: 0 });
    expect(await professional.demands.user.list()).toHaveLength(1);
  });
  it('redacts internal content and enforces note ownership and read-only access', async () => {
    const demandId = uuid(888);
    await kdb
      .insertInto('demands')
      .values({
        comment_gestionnaire: 'secret',
        id: demandId,
        legacy_values: JSON.stringify({ 'Emails envoyés': 'secret' }),
        network_id: 21,
        network_type: scope.type,
        user_id: testUsers.professionnel.id,
        validated: true,
      })
      .execute();
    await seedProEligibilityTestsAddress({ demand_id: demandId, source_address: 'Lyon' });
    await kdb
      .insertInto('user_permissions')
      .values({ ...scope, rcu_access: 'read', user_id: testUsers.collectivite.id })
      .execute();
    const reader = createTestCaller(testUsers.collectivite).demands.gestionnaire;
    expect(await manager.demands.dashboard()).toMatchObject({ groups: { 'a-traiter': 1, all: 1 } });
    expect(await professional.demands.dashboard()).toStrictEqual({ own: 1 });
    expect(await admin.demands.dashboard()).toStrictEqual({ requests: 0, toValidate: 0 });
    await admin.demands.gestionnaire.notes.save({ body: 'secret', demandId });
    const [note] = await manager.demands.gestionnaire.notes.list({ demandId });
    await expect(manager.demands.gestionnaire.notes.remove({ demandId, id: note.id })).rejects.toThrow();
    await expect(reader.notes.list({ demandId })).rejects.toThrow();
    await expect(reader.listEmails({ demand_id: demandId })).rejects.toThrow();
    expect(JSON.stringify(await reader.list())).not.toContain('secret');
    expect(JSON.stringify(await professional.demands.user.list())).not.toContain('secret');
    await admin.demands.gestionnaire.notes.remove({ demandId, id: note.id });
    expect(await manager.demands.gestionnaire.notes.list({ demandId })).toEqual([]);
  });
});
