import { TRPCError } from '@trpc/server';
import type { Kysely } from 'kysely';

import { createEvent } from '@/modules/events/server/service';
import { serverConfig } from '@/server/config';
import { type DB, kdb, sql } from '@/server/db/kysely';
import { logger } from '@/server/helpers/logger';
import { pseudonymizeEmail } from '@/utils/email';

import { isScalewayConfigured, listEmailEvents, listPermanentEmailFailures, unblockContact } from './scaleway-client';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Add permanent local exclusions from TEM history; never mirror provider removals or expiration. */
export async function collectEmailDeliveryFailures() {
  if (!isScalewayConfigured()) {
    logger.info('email failure collection skipped: Scaleway TEM API not configured');
    return { processed: 0, skipped: true };
  }
  const failures = await listPermanentEmailFailures();
  for (const failure of failures) {
    await blockEmailFromDeliveryEvent(failure);
  }
  await createEvent({
    context_type: 'email_delivery',
    data: { processed: failures.length },
    type: 'email_delivery_collected',
  });
  logger.info('email failure collection completed', { processed: failures.length });
  return { processed: failures.length, skipped: false };
}

/** Last fully successful collection, including runs with no failures or no new exclusions. */
export async function getLastSyncAt() {
  const collection = await kdb
    .selectFrom('events')
    .select('created_at')
    .where('type', '=', 'email_delivery_collected')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return collection?.created_at ?? null;
}

/** Manual collection uses the same exclusions and deduplication rules as the daily cron. */
export async function syncBlockedContacts() {
  const result = await collectEmailDeliveryFailures();
  if (result.skipped) {
    throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Scaleway TEM n’est pas configuré sur cette instance' });
  }
  return result;
}

/** Local exclusions always apply, independently of access to the provider API. */
export const getDeliverabilitySettings = () => ({
  configured: isScalewayConfigured(),
  writesEnabled: !isScalewayConfigured() || serverConfig.SCW_TEM_ALLOW_WRITES,
});

/** Local status, without a provider request. */
export async function getEmailDeliverability(rawEmail: string) {
  const blocked = await kdb
    .selectFrom('email_blocked_contacts')
    .select(['reason_code', 'blocked_at'])
    .where('email', '=', normalizeEmail(rawEmail))
    .executeTakeFirst();
  return { ...getDeliverabilitySettings(), blocked: blocked ?? null };
}

/**
 * Latest Scaleway delivery statuses for recent emails of one recipient. An API failure is returned as `error`
 * rather than thrown, so the raw Scaleway message (e.g. unauthorised IP) is shown to the admin.
 */
export async function listEmailEventsForAdmin(rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  if (!isScalewayConfigured()) {
    return { error: 'Suivi Scaleway TEM non configuré (clé, projet ou domaine manquant)', events: [] };
  }
  try {
    const events = await listEmailEvents(email);
    return {
      error: null,
      events: events.map((event) => ({
        date: new Date(event.date).toISOString(),
        event: event.event,
        messageId: event.messageId ?? null,
        reason: event.reason ?? null,
        subject: event.subject ?? null,
      })),
    };
  } catch (error) {
    logger.error('scaleway listEmailEvents failed', { email: pseudonymizeEmail(email), error });
    return { error: error instanceof Error ? error.message : 'unknown error', events: [] };
  }
}

/**
 * Admin inventory of permanent local exclusions, with the matching account and the number of demands using the address.
 */
export async function listBlockedContacts() {
  return kdb
    .selectFrom('email_blocked_contacts as ebc')
    .select((eb) => [
      'ebc.email',
      'ebc.reason_code',
      'ebc.blocked_at',
      'ebc.synced_at',
      eb
        .selectFrom('users')
        .select('users.id')
        .where((eb2) => eb2(eb2.fn<string>('lower', ['users.email']), '=', eb2.ref('ebc.email')))
        .limit(1)
        .as('user_id'),
      // deactivated accounts are hidden by default on the admin page: nothing to fix for them
      eb
        .selectFrom('users')
        .select('users.active')
        .where((eb2) => eb2(eb2.fn<string>('lower', ['users.email']), '=', eb2.ref('ebc.email')))
        .limit(1)
        .as('user_active'),
      sql<number>`(${eb
        .selectFrom('demands')
        .select((eb2) => eb2.fn.countAll().as('count'))
        .where('demands.deleted_at', 'is', null)
        .where((eb2) => eb2(sql<string>`lower(${eb2.ref('demands.legacy_values')}->>'Mail')`, '=', eb2.ref('ebc.email')))})::int`.as(
        'demands_count'
      ),
    ])
    .orderBy('ebc.blocked_at', 'desc')
    .execute();
}

/** Explicit admin unblock; provider expiration or delivery never clears a local exclusion. */
export async function unblockEmail(rawEmail: string, actor: { adminUserId: string }) {
  const email = normalizeEmail(rawEmail);
  if (isScalewayConfigured() && !serverConfig.SCW_TEM_ALLOW_WRITES) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Le déblocage des emails est désactivé sur cette instance' });
  }
  // Clear the provider first: a failed API call must keep the local protection.
  const wasBlockedAtScaleway = isScalewayConfigured() ? await unblockContact(email) : false;
  const wasBlocked = await kdb.transaction().execute(async (transaction) => {
    const removed = await transaction.deleteFrom('email_blocked_contacts').where('email', '=', email).returning('email').executeTakeFirst();
    if (removed) {
      const owners = await findEmailOwners(email, transaction);
      if (owners.length > 0) {
        await transaction
          .insertInto('events')
          .values(
            owners.map((owner) => ({
              author_id: actor.adminUserId,
              context_id: owner.id,
              context_type: owner.type,
              data: { email, source: 'admin' },
              type: owner.type === 'user' ? ('user_email_unblocked' as const) : ('demand_email_unblocked' as const),
            }))
          )
          .execute();
      }
    }
    return !!removed || wasBlockedAtScaleway;
  });
  logger.info('email unblocked', { admin_user_id: actor.adminUserId, email: pseudonymizeEmail(email) });
  return { wasBlocked };
}

/** Persist the receipt and exclusion atomically, including addresses with no account or demand. */
export async function blockEmailFromDeliveryEvent(event: { id: string; email: string; reason: string; createdAt: Date }) {
  const email = normalizeEmail(event.email);
  await kdb.transaction().execute(async (transaction) => {
    const receipt = await transaction
      .insertInto('email_delivery_events')
      .values({ id: event.id })
      .onConflict((conflict) => conflict.column('id').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!receipt) {
      return; // Polling the same failure again must not undo an explicit admin unblock.
    }
    const blocked = await transaction
      .insertInto('email_blocked_contacts')
      .values({ blocked_at: event.createdAt, email, reason_code: event.reason })
      .onConflict((conflict) => conflict.column('email').doNothing())
      .returning('email')
      .executeTakeFirst();
    if (!blocked) {
      return;
    }
    const owners = await findEmailOwners(email, transaction);
    if (owners.length > 0) {
      await transaction
        .insertInto('events')
        .values(
          owners.map((owner) => ({
            author_id: null,
            context_id: owner.id,
            context_type: owner.type,
            created_at: event.createdAt,
            data: { email, reason_code: event.reason },
            type: owner.type === 'user' ? ('user_email_blocked' as const) : ('demand_email_blocked' as const),
          }))
        )
        .execute();
    }
  });
}

async function findEmailOwners(email: string, database: Kysely<DB>) {
  const [users, demands] = await Promise.all([
    database.selectFrom('users').select('id').where(sql<string>`lower(trim(email))`, '=', email).execute(),
    database
      .selectFrom('demands')
      .select('id')
      .where('deleted_at', 'is', null)
      .where(sql<string>`lower(trim(legacy_values->>'Mail'))`, '=', email)
      .execute(),
  ]);
  return [
    ...users.map((user) => ({ id: user.id, type: 'user' as const })),
    ...demands.map((demand) => ({ id: demand.id, type: 'demand' as const })),
  ];
}
