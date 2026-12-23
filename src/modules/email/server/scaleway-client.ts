import { z } from 'zod';

import { serverConfig } from '@/server/config';
import { logger } from '@/server/helpers/logger';
import { FetchError, fetchJSON, fetchText } from '@/utils/network';

const SCALEWAY_API_BASE_URL = 'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par';
const PAGE_SIZE = 100;
const EMAILS_LIMIT = 200;
const HISTORY_DAYS = 90;

// Validate provider responses before using them to mutate exclusions.
const zBlocklist = z.object({
  created_at: z.iso.datetime({ offset: true }),
  custom: z.boolean(),
  email: z.email(),
  ends_at: z.iso.datetime({ offset: true }).nullable(),
  id: z.string(),
  type: z.string(),
});
const zBlocklistsResponse = z.object({ blocklists: z.array(zBlocklist), total_count: z.number().int().nonnegative() });
const zEmailsResponse = z.object({
  emails: z.array(
    z.object({
      created_at: z.iso.datetime({ offset: true }),
      message_id: z.string(),
      status: z.string(),
      status_details: z.string().nullable(),
      subject: z.string(),
      updated_at: z.iso.datetime({ offset: true }).nullable(),
    })
  ),
  total_count: z.number().int().nonnegative(),
});

const zRecipient = z.email();
const zPermanentFailuresResponse = z.object({
  emails: z.array(
    z.object({
      created_at: z.iso.datetime({ offset: true }),
      flags: z.array(z.string()),
      id: z.uuid(),
      mail_rcpt: z.string().trim().toLowerCase(),
      updated_at: z.iso.datetime({ offset: true }).nullable(),
    })
  ),
  total_count: z.number().int().nonnegative(),
});

const permanentFailureReasons = [
  { flag: 'mailbox_not_found', reason: 'mailbox_not_found' },
  { flag: 'hard_bounce', reason: 'hardBounce' },
  { flag: 'spam', reason: 'spam' },
] as const;

/** Scan retained failures on every run: late bounces and downtime must not be skipped by a creation-date cursor. */
export async function listPermanentEmailFailures() {
  const until = new Date().toISOString();
  const invalidRecipientIds = new Set<string>();
  const failures = new Map<string, { id: string; email: string; reason: string; createdAt: Date }>();
  for (const filter of permanentFailureReasons) {
    let page = 1;
    let receivedCount = 0;
    while (true) {
      const response = zPermanentFailuresResponse.parse(
        await fetchJSON<unknown>(`${SCALEWAY_API_BASE_URL}/emails`, {
          headers: getHeaders(),
          params: {
            domain_id: serverConfig.SCW_TEM_DOMAIN_ID,
            flags: filter.flag,
            order_by: 'created_at_asc',
            page,
            page_size: PAGE_SIZE,
            project_id: serverConfig.SCW_DEFAULT_PROJECT_ID,
            until,
          },
          signal: AbortSignal.timeout(30_000),
        })
      );
      response.emails.forEach((email) => {
        if (!zRecipient.safeParse(email.mail_rcpt).success) {
          invalidRecipientIds.add(email.id);
          return;
        }
        const failure = permanentFailureReasons.find((candidate) => email.flags.includes(candidate.flag));
        if (failure && !failures.has(email.id)) {
          failures.set(email.id, {
            createdAt: new Date(email.updated_at ?? email.created_at),
            email: email.mail_rcpt,
            id: email.id,
            reason: failure.reason,
          });
        }
      });
      receivedCount += response.emails.length;
      if (receivedCount >= response.total_count) {
        break;
      }
      if (response.emails.length === 0) {
        throw new Error('Scaleway TEM returned an incomplete failure list');
      }
      page += 1;
    }
  }
  if (invalidRecipientIds.size > 0) {
    logger.warn('Scaleway TEM failures skipped due to invalid recipients', { count: invalidRecipientIds.size });
  }
  return [...failures.values()];
}

export const isScalewayConfigured = () =>
  !!(serverConfig.SCW_SECRET_KEY && serverConfig.SCW_DEFAULT_PROJECT_ID && serverConfig.SCW_TEM_DOMAIN_ID);

const getHeaders = (): Record<string, string> => ({
  accept: 'application/json',
  'X-Auth-Token': serverConfig.SCW_SECRET_KEY ?? '',
});

/** Lists every blocklist entry for the configured sending domain, including expired entries for deletion. */
async function listBlocklists(email?: string) {
  const blocklists: z.infer<typeof zBlocklist>[] = [];
  let page = 1;
  while (true) {
    const response = zBlocklistsResponse.parse(
      await fetchJSON<unknown>(`${SCALEWAY_API_BASE_URL}/blocklists`, {
        headers: getHeaders(),
        params: { domain_id: serverConfig.SCW_TEM_DOMAIN_ID, email, order_by: 'created_at_desc', page, page_size: PAGE_SIZE },
      })
    );
    blocklists.push(...response.blocklists);
    if (blocklists.length >= response.total_count) {
      return blocklists;
    }
    if (response.blocklists.length === 0) {
      throw new Error('Scaleway TEM returned an incomplete blocklist');
    }
    page += 1;
  }
}

/** Latest known delivery status of the 200 most recent emails created in the last 90 days, within TEM retention. */
export async function listEmailEvents(email: string) {
  const emails: z.infer<typeof zEmailsResponse>['emails'] = [];
  const since = new Date(Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let page = 1;
  while (emails.length < EMAILS_LIMIT) {
    const response = zEmailsResponse.parse(
      await fetchJSON<unknown>(`${SCALEWAY_API_BASE_URL}/emails`, {
        headers: getHeaders(),
        params: {
          domain_id: serverConfig.SCW_TEM_DOMAIN_ID,
          mail_rcpt: email,
          order_by: 'created_at_desc',
          page,
          page_size: PAGE_SIZE,
          project_id: serverConfig.SCW_DEFAULT_PROJECT_ID,
          since,
        },
      })
    );
    emails.push(...response.emails);
    if (emails.length >= response.total_count || response.emails.length === 0) {
      break;
    }
    page += 1;
  }
  return emails
    .slice(0, EMAILS_LIMIT)
    .map((email) => ({
      date: email.updated_at ?? email.created_at,
      event: email.status,
      messageId: email.message_id,
      reason: email.status_details,
      subject: email.subject,
    }))
    .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
}

/** Deletes all entries for the recipient in the configured domain; a concurrent deletion is harmless. */
export async function unblockContact(email: string): Promise<boolean> {
  const blocklists = await listBlocklists(email);
  await Promise.all(
    blocklists.map(async (blocklist) => {
      try {
        await fetchText(`${SCALEWAY_API_BASE_URL}/blocklists/${encodeURIComponent(blocklist.id)}`, {
          headers: getHeaders(),
          method: 'DELETE',
        });
      } catch (error) {
        if (!(error instanceof FetchError && error.status === 404)) {
          throw error;
        }
      }
    })
  );
  return blocklists.length > 0;
}
