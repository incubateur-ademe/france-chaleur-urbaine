import nodemailer from 'nodemailer';

import { businessRules } from '@/modules/app/business-rules';
import { serverConfig } from '@/server/config';
import { logger } from '@/server/helpers/logger';

import type { EmailTraceKey } from './constants';
import { type EmailType, renderEmail } from './email.config';
import { type EmailTrace, recordEmailsSent } from './server/audit';
import { EmailExcludedError, ensureEmailRecipientsAllowed } from './server/exclusions';

/** `id` is the account of the recipient: leave it out for a recipient without account (requester of a demand or of a network change request). */
type EmailRecipient = { id?: string; email: string };

type EmailParams = Parameters<typeof mailTransport.sendMail>[0];

/**
 * Every email is traced by an `email_sent` audit event attached to what it is about: `{ demandId }`, `{ userId }`…
 * `{ trace: false }` only when the caller records the send itself: a notification traced once per demand with all its
 * recipients, or an email that already has a dedicated event.
 * `onExcluded: 'skip'` returns null without SMTP or audit; the default rejects excluded recipients.
 */
type SendEmailOptions = Omit<EmailParams, 'html' | 'text' | 'to'> &
  ({ onExcluded?: 'throw'; beforeSmtp?: never } | { onExcluded: 'skip'; beforeSmtp?: () => Promise<boolean> }) &
  ((EmailTrace & { trace?: never }) | ({ trace: false } & { [Key in EmailTraceKey]?: never }));

type SentEmailResult = { messageId: string };

const mailTransport = nodemailer.createTransport({
  auth: {
    pass: serverConfig.MAIL_PASS,
    user: serverConfig.MAIL_USER,
  },
  connectionTimeout: 30000,
  dnsTimeout: 30000,
  greetingTimeout: 30000,
  host: serverConfig.MAIL_HOST,
  maxConnections: businessRules.emailSendConcurrency.value,
  maxMessages: 100,
  pool: true,
  port: serverConfig.MAIL_PORT,
  requireTLS: serverConfig.MAIL_HOST === 'smtp.tem.scaleway.com',
  secure: [465, 2465].includes(serverConfig.MAIL_PORT),
  socketTimeout: 30000,
});

/**
 * Renders and sends a template email, then records its `email_sent` audit event on the traced context.
 * The trace never fails a sent email: a failed record is logged.
 */
export function sendEmailTemplate<Type extends EmailType>(
  type: Type,
  recipient: EmailRecipient,
  templateProps: Parameters<typeof renderEmail<Type>>[1],
  options: SendEmailOptions & { onExcluded?: 'throw' }
): Promise<SentEmailResult>;
export function sendEmailTemplate<Type extends EmailType>(
  type: Type,
  recipient: EmailRecipient,
  templateProps: Parameters<typeof renderEmail<Type>>[1],
  options: SendEmailOptions
): Promise<SentEmailResult | null>;
export async function sendEmailTemplate<Type extends EmailType>(
  type: Type,
  recipient: EmailRecipient,
  templateProps: Parameters<typeof renderEmail<Type>>[1],
  options: SendEmailOptions
): Promise<SentEmailResult | null> {
  try {
    await ensureEmailRecipientsAllowed(recipient.email, options.cc, options.bcc);
  } catch (error) {
    if (options.onExcluded !== 'skip' || !(error instanceof EmailExcludedError)) {
      throw error;
    }
    logger.info('email skipped: recipient excluded', { type });
    return null;
  }
  const { subject: defaultSubject, html, text } = await renderEmail(type, templateProps);

  // After this boundary a failure can no longer guarantee that nothing was sent.
  if (options.beforeSmtp && !(await options.beforeSmtp())) {
    return null;
  }
  const info = await mailTransport.sendMail({
    bcc: options.bcc,
    cc: options.cc,
    from: options.from || serverConfig.MAIL_FROM,
    html,
    replyTo: options.replyTo,
    subject: options.subject ?? defaultSubject,
    text,
    to: recipient.email,
  });

  logger.info(`send email ${type}`, {
    messageId: info.messageId,
    recipient: recipient.id,
    type,
  });

  if (options.trace !== false) {
    await recordEmailsSent([
      {
        emailType: type,
        recipient: { ...(recipient.id ? { id: recipient.id, type: 'user' } : { type: 'requester' }), message_id: info.messageId },
        trace: options,
      },
    ]).catch((error) => logger.error('email audit event failed', { error, messageId: info.messageId, type }));
  }

  return { messageId: info.messageId };
}
