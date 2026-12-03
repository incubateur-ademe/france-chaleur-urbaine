import type { EmailEventRecipient } from '@/modules/events/constants';
import { createEvents } from '@/modules/events/server/service';
import { ObjectEntries } from '@/utils/typescript';

import { type EmailTraceKey, emailTraceContexts } from '../constants';
import { type EmailType, emails } from '../email.config';

/**
 * What a sent email is about, as exactly one id (`{ demandId }`, `{ userId }`…): its `email_sent` event is attached to it,
 * so that the history of a demand or of an account lists the email.
 */
export type EmailTrace = {
  [Key in EmailTraceKey]: { [TraceKey in Key]: string } & { [OtherKey in Exclude<EmailTraceKey, Key>]?: never };
}[EmailTraceKey];

export type SentEmail = {
  trace: EmailTrace;
  emailType: EmailType;
  recipient: EmailEventRecipient;
};

/** Context of the audit event of a traced email. */
const getTraceContext = (trace: EmailTrace) => {
  const [context] = ObjectEntries(emailTraceContexts).flatMap(([key, type]) => {
    const id = trace[key];
    return id ? [{ id, type }] : [];
  });
  return context;
};

/**
 * Records the `email_sent` audit events of sent emails: one event per context and per template, listing every recipient,
 * so that a digest sent to several accounts about the same demand appears once in the history of that demand.
 */
export const recordEmailsSent = async (sentEmails: SentEmail[]) => {
  const sentEmailsByEvent = Map.groupBy(
    sentEmails.map((sentEmail) => ({ ...sentEmail, context: getTraceContext(sentEmail.trace) })),
    (sentEmail) => `${sentEmail.context.type}:${sentEmail.context.id}:${sentEmail.emailType}`
  );

  await createEvents(
    [...sentEmailsByEvent.values()].map((eventSentEmails) => ({
      context_id: eventSentEmails[0].context.id,
      context_type: eventSentEmails[0].context.type,
      data: {
        email_label: emails[eventSentEmails[0].emailType].label,
        email_type: eventSentEmails[0].emailType,
        recipients: eventSentEmails.map((sentEmail) => sentEmail.recipient),
      },
      type: 'email_sent' as const,
    }))
  );
};
