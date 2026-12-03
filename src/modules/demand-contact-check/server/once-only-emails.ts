import { kdb, sql } from '@/server/db/kysely';

import type { OnceOnlyDemandEmail } from '../constants';
import { type DemandRef, demandTables } from './demand-kinds';

/** Filter of the demands that did not get a once-only email yet. */
export const isNotSent = (email: OnceOnlyDemandEmail) => sql<boolean>`not (${sql.ref('sent_emails')} ? ${email}::text)`;

/**
 * Reserves a once-only email of a demand before it is sent, so that two runs can never send it twice.
 * Returns the token of the requester links (created with the first reservation), or undefined when the email is already reserved.
 */
export const claimOnceOnlyEmail = async (demand: DemandRef, email: OnceOnlyDemandEmail) =>
  await kdb
    .updateTable(demandTables[demand.kind])
    .set({
      requester_token: sql<string>`coalesce(${sql.ref('requester_token')}, gen_random_uuid())`,
      sent_emails: sql`${sql.ref('sent_emails')} || ${JSON.stringify({ [email]: new Date().toISOString() })}::jsonb`,
    })
    .where('id', '=', demand.id)
    .where(isNotSent(email))
    .returning(sql<string>`${sql.ref('requester_token')}`.as('token'))
    .executeTakeFirst();

/** Gives a reserved email back after a failed send, so that the next run tries again. */
export const releaseOnceOnlyEmail = async (demand: DemandRef, email: OnceOnlyDemandEmail) => {
  await kdb
    .updateTable(demandTables[demand.kind])
    .set({ sent_emails: sql`${sql.ref('sent_emails')} - ${email}::text` })
    .where('id', '=', demand.id)
    .execute();
};
