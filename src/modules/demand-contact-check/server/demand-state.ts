import { DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT } from '@/modules/chaleur-renouvelable/constants';
import { kdb, sql } from '@/server/db/kysely';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import type { OnceOnlyDemandEmail } from '../constants';

/**
 * What the contact check keeps on a demand, on both demand tables: the date it was taken in charge and the once-only emails
 * already sent. Free of any email sending: the code that changes a demand status imports it.
 */

/** The two kinds of demands the contact check covers, named after their audit event context, with their table. */
export const demandTables = {
  ccrt_demand: 'demands_chaleur_renouvelable',
  demand: 'demands',
} as const;
export type DemandKind = keyof typeof demandTables;
export type DemandRef = { kind: DemandKind; id: string };

/** Status that means a demand was taken in charge, and where each table keeps the status of a demand. */
const recontactedStatus = {
  ccrt_demand: { current: sql<string>`${sql.ref('status')}`, value: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT },
  demand: { current: sql<string | null>`${sql.ref('legacy_values')}->>'Status'`, value: DEMANDE_STATUS.RECONTACTED },
} as const;

/**
 * Column to merge into the update of a demand status, on both demand tables: dates the first time the demand gets its
 * « Recontacté » status, which starts the delay of the contact check. Later passages keep the first date.
 * Only a change of status dates a demand: writing « Recontacté » again on a demand that already holds it (email asking for
 * documents, partner resending its statuses) would bring the demands handled before the feature into the check.
 */
export const resolveHandledAt = (kind: DemandKind, nextStatus: string | undefined) => {
  const { current, value } = recontactedStatus[kind];
  return nextStatus === value
    ? {
        // the right-hand side of an update reads the row as it was: `current` is the status being replaced
        handled_at: sql<Date | null>`case when ${current} is distinct from ${value} then coalesce(${sql.ref('handled_at')}, now()) else ${sql.ref('handled_at')} end`,
      }
    : {};
};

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
