import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sendEmailTemplate } from '@/modules/email';
import { defaultUserPreferences, type NotificationPreferences } from '@/modules/users/constants';
import { updateUserPreferences } from '@/modules/users/server/service';
import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedDemand, seedDemandeChaleurRenouvelable, seedTableUser } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { deliverDemandNotifications } from './demand-notifications';
import { notifyGestionnairesOfUnhandledDemands } from './manager-notifications';
import { setNotificationActor } from './notification-actor';

vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'sent' }) }));
const sent = vi.mocked(sendEmailTemplate);
const first = uuid(101);
const second = uuid(102);
const network = { commune_code: '74258', network_id: 1233, network_type: 'reseau_de_chaleur' } as const;
const grant = { rcu_access: 'write', resource_id: '1233', type: network.network_type } as const;
const seed = async (id: string, settings: Partial<NotificationPreferences> = {}) => {
  await seedTableUser([
    { id, preferences: JSON.stringify({ notifications: { ...defaultUserPreferences.notifications, ...settings } }), role: 'gestionnaire' },
  ]);
  await kdb
    .insertInto('user_permissions')
    .values({ ...grant, territory_codes: ['74258'], user_id: id })
    .execute();
};
const dateRows = async (iso: string) => {
  await kdb
    .updateTable('demand_notifications')
    .set({ available_at: new Date(iso) })
    .execute();
};
const run = (iso: string) => deliverDemandNotifications(new Date(iso));
const queue = () => kdb.selectFrom('demand_notifications').selectAll().execute();

describe('scheduled demand emails', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanDatabase();
  });
  it('preserves Tuesday reminders when moving a daily account to the new weekly digest', async () => {
    await seed(first, { new_demands: 'daily', pending_demands_reminder: true, status_changes: undefined });
    await updateUserPreferences(first, { notifications: { new_demands: 'weekly' } });
    const demand = await seedDemand(network);
    expect(await queue()).toMatchObject([{ kind: 'new_demands' }]);
    await dateRows('2027-03-27T18:00:00Z');
    await run('2027-03-29T08:00:00Z');
    await notifyGestionnairesOfUnhandledDemands();
    expect(sent).toHaveBeenCalledTimes(1);
    await kdb
      .updateTable('events')
      .set({ created_at: new Date(Date.now() - 9 * 86400000) })
      .where('context_id', '=', demand.id)
      .execute();
    await notifyGestionnairesOfUnhandledDemands();
    expect(sent).toHaveBeenCalledTimes(2);
    expect(sent.mock.calls[1][0]).toBe('demands.gestionnaire.rappel-demandes-en-attente');
  });
  it('requires validation, sector membership and current write access', async () => {
    await seed(first);
    await seed(second);
    await seedDemand({ ...network, commune_code: '74000' });
    const demand = await seedDemand({ ...network, validated: false });
    expect(await queue()).toHaveLength(0);
    await kdb.updateTable('demands').set({ validated: true }).where('id', '=', demand.id).execute();
    await kdb.updateTable('user_permissions').set({ rcu_access: 'read' }).where('user_id', '=', second).execute();
    await Promise.all([deliverDemandNotifications(), deliverDemandNotifications()]);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][1]).toMatchObject({ id: first });
    expect(sent.mock.calls[0][2]).toMatchObject({ frequency: 'immediate', items: [{ id: demand.id }] });
  });
  it.each([
    ['weekly', '2027-03-29T08:00:00Z'],
    ['monthly', '2027-04-01T08:00:00Z'],
  ] as const)('combines both domains once at 10:00 Paris time (%s)', async (frequency, when) => {
    await seed(first, { new_demands: frequency, pending_demands_reminder: 'none' });
    await kdb
      .insertInto('user_permissions')
      .values([
        { renewable_access: 'write', resource_id: '74', type: 'departement', user_id: first },
        { renewable_access: 'write', resource_id: '74258', type: 'commune', user_id: first },
      ])
      .execute();
    await seedDemand(network);
    await seedDemandeChaleurRenouvelable({ commune_code: '74258', departement_code: '74', validated: true });
    await dateRows('2027-03-27T18:00:00Z');
    expect(await queue()).toHaveLength(2);
    await deliverDemandNotifications(new Date(Date.parse(when) - 1000));
    expect(sent).not.toHaveBeenCalled();
    await run(when);
    await run(when);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][2]).toMatchObject({
      frequency,
      items: expect.arrayContaining([expect.objectContaining({ renewable: true }), expect.objectContaining({ renewable: false })]),
    });
    expect(await queue()).toHaveLength(0);
  });
  it('only notifies other responders of a real status change', async () => {
    for (const id of [first, second]) {
      await seed(id, { new_demands: 'none', status_changes: 'immediate' });
    }
    const demand = await seedDemand(network);
    await kdb.transaction().execute(async (tx) => {
      await setNotificationActor(tx, first);
      for (let i = 0; i < 2; i++) {
        await tx
          .updateTable('demands')
          .set({ legacy_values: JSON.stringify({ Status: DEMANDE_STATUS.RECONTACTED }) })
          .where('id', '=', demand.id)
          .execute();
      }
    });
    await deliverDemandNotifications();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][1]).toMatchObject({ id: second });
    expect(sent.mock.calls[0][2]).toMatchObject({ items: [{ kind: 'status_changes', status: DEMANDE_STATUS.RECONTACTED }] });
  });
  it('waits seven days and stops reminders when the demand is handled', async () => {
    await seed(first, { new_demands: 'none', pending_demands_reminder: 'weekly' });
    const demand = await seedDemand(network);
    await dateRows('2027-01-04T09:00:00Z');
    await run('2027-01-11T08:59:59Z');
    expect(sent).not.toHaveBeenCalled();
    await run('2027-01-11T09:00:00Z');
    await run('2027-01-11T09:01:00Z');
    expect(sent).toHaveBeenCalledTimes(1);
    await run('2027-01-18T09:00:00Z');
    expect(sent).toHaveBeenCalledTimes(2);
    await kdb
      .updateTable('demands')
      .set({ legacy_values: JSON.stringify({ Status: DEMANDE_STATUS.DONE }) })
      .where('id', '=', demand.id)
      .execute();
    expect(await queue()).toHaveLength(0);
  });
  it('retains the failed send for retry', async () => {
    await seed(first, { pending_demands_reminder: 'none' });
    await seedDemand(network);
    sent.mockRejectedValueOnce(new Error('SMTP'));
    await expect(deliverDemandNotifications()).rejects.toThrow();
    expect(await queue()).toHaveLength(1);
    await deliverDemandNotifications();
    expect(await queue()).toHaveLength(0);
  });
});

describe('changes between publication and delivery', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanDatabase();
  });
  it('checks exclusions, opt-outs and removed access before a monthly send', async () => {
    for (const id of [first, second, uuid(103)]) {
      await seed(id, { new_demands: 'monthly', pending_demands_reminder: 'none' });
    }
    await seedDemand(network);
    await dateRows('2027-01-08T09:00:00Z');
    expect(await queue()).toHaveLength(3);
    await kdb.deleteFrom('user_permissions').where('user_id', '=', first).execute();
    await kdb
      .updateTable('users')
      .set({ preferences: JSON.stringify({ notifications: { new_demands: 'none' } }) })
      .where('id', '=', second)
      .execute();
    const { email } = await kdb.selectFrom('users').select('email').where('id', '=', uuid(103)).executeTakeFirstOrThrow();
    await kdb
      .insertInto('email_blocked_contacts')
      .values({ blocked_at: new Date(), email: email.toLowerCase(), reason_code: 'hardBounce' })
      .execute();
    await run('2027-02-01T09:00:00Z');
    expect(sent).not.toHaveBeenCalled();
    expect(await queue()).toHaveLength(0);
  });
  it('keeps only the latest status in the renewable heat digest', async () => {
    await seed(first, { new_demands: 'none', pending_demands_reminder: 'none', status_changes: 'monthly' });
    await kdb
      .insertInto('user_permissions')
      .values({ renewable_access: 'write', resource_id: '74', type: 'departement', user_id: first })
      .execute();
    const demand = await seedDemandeChaleurRenouvelable({ departement_code: '74', validated: true });
    await kdb
      .updateTable('demands_chaleur_renouvelable')
      .set({ status: 'Recontacté pour premier échange' })
      .where('id', '=', demand.id)
      .execute();
    await kdb.updateTable('demands_chaleur_renouvelable').set({ status: 'Non pertinent' }).where('id', '=', demand.id).execute();
    const changes = await queue();
    expect(changes).toHaveLength(2);
    await run('2028-01-01T09:00:00Z');
    expect(sent.mock.calls[0][2]).toMatchObject({ items: [{ id: demand.id, status: 'Non pertinent' }] });
  });
  it('does not repeat a successful immediate notification after a partial failure', async () => {
    await seed(first, { pending_demands_reminder: 'none' });
    await seedDemand(network);
    await seedDemand(network);
    sent.mockRejectedValueOnce(new Error('SMTP'));
    await expect(deliverDemandNotifications()).rejects.toThrow();
    expect(await queue()).toHaveLength(1);
    await deliverDemandNotifications();
    expect(sent).toHaveBeenCalledTimes(3);
    expect(await queue()).toHaveLength(0);
  });
});
