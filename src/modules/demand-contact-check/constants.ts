import { z } from 'zod';

import { dayjs } from '@/utils/date';

/** Emails a demand receives at most once. */
export const onceOnlyDemandEmails = ['contact_check', 'contact_check_reminder'] as const;
export type OnceOnlyDemandEmail = (typeof onceOnlyDemandEmails)[number];

/**
 * Shape of the `sent_emails` column of both demand tables: the send date (ISO) of each once-only email.
 * It is the guard against a second send, claimed before the email leaves; the history of the sends lives in the `email_sent` events.
 */
export type DemandSentEmails = Partial<Record<OnceOnlyDemandEmail, string>>;

/** Page the links of the contact check email open; the former satisfaction survey used the same address and parameters. */
export const CONTACT_CHECK_PATH = '/satisfaction';

export const getContactCheckUrl = (token: string, contacted: boolean) => `${CONTACT_CHECK_PATH}?id=${token}&satisfaction=${contacted}`;

/** Date as written in the emails of the contact check. */
export const formatEmailDate = (date: Date | string) => dayjs(date).tz('Europe/Paris').format('DD/MM/YYYY');

/** Answer of the requester as shown in the admin lists (cell, filter, export), empty while unanswered. */
export const getRequesterContactedLabel = (contacted: boolean | null | undefined) =>
  contacted === true ? 'Oui' : contacted === false ? 'Non' : '';

export const zSubmitContactCheckAnswerInput = z.object({
  contacted: z.boolean(),
  token: z.uuid(),
});

export const zAddContactCheckCommentInput = z.object({
  comment: z.string().trim().min(1, 'Le commentaire est requis'),
  token: z.uuid(),
});
