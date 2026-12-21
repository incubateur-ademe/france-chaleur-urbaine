import { TRPCError } from '@trpc/server';
import type { SendMailOptions } from 'nodemailer';
import addressparser from 'nodemailer/lib/addressparser';

import { kdb } from '@/server/db/kysely';

/** A refused send is an error, so callers cannot audit it or mark it as successfully sent. */
export class EmailExcludedError extends TRPCError {
  constructor() {
    super({
      code: 'PRECONDITION_FAILED',
      message: 'Envoi impossible : un destinataire est exclu des emails à la suite d’un rejet. Contactez l’équipe FCU.',
    });
  }
}

/** Reject the whole message when any To/Cc/Bcc address is excluded, using SMTP's address parser. */
export async function ensureEmailRecipientsAllowed(...recipients: SendMailOptions['to'][]) {
  const addresses = recipients.flatMap(getRecipientAddresses).map((email) => email.trim().toLowerCase());
  if (addresses.length === 0) {
    return;
  }
  const excluded = await kdb
    .selectFrom('email_blocked_contacts')
    .select('email')
    .where('email', 'in', addresses)
    .limit(1)
    .executeTakeFirst();
  if (excluded) {
    throw new EmailExcludedError();
  }
}

function getRecipientAddresses(recipient: SendMailOptions['to']): string[] {
  if (!recipient) {
    return [];
  }
  if (Array.isArray(recipient)) {
    return recipient.flatMap(getRecipientAddresses);
  }
  if (typeof recipient === 'string') {
    return addressparser(recipient, { flatten: true }).map((mailbox) => mailbox.address);
  }
  return [...(recipient.address ? [recipient.address] : []), ...(recipient.group ?? []).flatMap(getRecipientAddresses)];
}
