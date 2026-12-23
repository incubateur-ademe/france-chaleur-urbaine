import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { serverConfig } from '@/server/config';
import { logger } from '@/server/helpers/logger';
import { uuid } from '@/tests/helpers';
import { FetchError, fetchJSON, fetchText } from '@/utils/network';

import { isScalewayConfigured, listEmailEvents, listPermanentEmailFailures, unblockContact } from './scaleway-client';

vi.mock('@/utils/network', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/network')>()),
  fetchJSON: vi.fn(),
  fetchText: vi.fn(),
}));

const blocklist = (id: string, overrides = {}) => ({
  created_at: '2026-09-01T12:00:00Z',
  custom: false,
  email: 'recipient@example.com',
  ends_at: null,
  id,
  type: 'mailbox_not_found',
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('Unexpected real HTTP request')))
  );
  serverConfig.SCW_SECRET_KEY = 'test-secret';
  serverConfig.SCW_DEFAULT_PROJECT_ID = 'test-project';
  serverConfig.SCW_TEM_DOMAIN_ID = 'test-domain';
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Scaleway configuration', () => {
  it('requires the secret, project and domain together', () => {
    expect(isScalewayConfigured()).toStrictEqual(true);
    serverConfig.SCW_TEM_DOMAIN_ID = undefined;
    expect(isScalewayConfigured()).toStrictEqual(false);
  });
});

const failedEmail = (id: number, overrides = {}) => ({
  created_at: '2026-09-11T12:00:00Z',
  flags: ['hard_bounce'],
  id: uuid(id),
  mail_rcpt: 'RECIPIENT@example.fr',
  updated_at: '2026-12-09T11:00:00Z',
  ...overrides,
});

describe('listPermanentEmailFailures', () => {
  it('paginates without the admin history cap, scopes the domain/project and deduplicates flags', async () => {
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce({ emails: Array.from({ length: 100 }, (_, index) => failedEmail(index + 1)), total_count: 202 })
      .mockResolvedValueOnce({ emails: Array.from({ length: 100 }, (_, index) => failedEmail(index + 101)), total_count: 202 })
      .mockResolvedValueOnce({ emails: [failedEmail(201), failedEmail(202)], total_count: 202 })
      .mockResolvedValueOnce({ emails: [failedEmail(1)], total_count: 1 })
      .mockResolvedValueOnce({ emails: [failedEmail(203, { flags: ['spam'] })], total_count: 1 });
    const failures = await listPermanentEmailFailures();
    expect(failures).toHaveLength(203);
    expect(failures[0]).toStrictEqual({
      createdAt: new Date('2026-12-09T11:00:00Z'),
      email: 'recipient@example.fr',
      id: uuid(1),
      reason: 'hardBounce',
    });
    expect(fetchJSON).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/emails'),
      expect.objectContaining({
        params: {
          domain_id: 'test-domain',
          flags: 'mailbox_not_found',
          order_by: 'created_at_asc',
          page: 2,
          page_size: 100,
          project_id: 'test-project',
          until: '2026-12-09T12:00:00.000Z',
        },
      })
    );
    expect(vi.mocked(fetchJSON).mock.calls.map(([, options]) => options?.params?.flags)).toStrictEqual([
      'mailbox_not_found',
      'mailbox_not_found',
      'mailbox_not_found',
      'hard_bounce',
      'spam',
    ]);
  });

  it.each([
    { flags: ['mailbox_not_found', 'hard_bounce'], reason: 'mailbox_not_found' },
    { flags: ['hard_bounce'], reason: 'hardBounce' },
    { flags: ['spam'], reason: 'spam' },
  ])('uses the permanent reason from $flags', async ({ flags, reason }) => {
    vi.mocked(fetchJSON).mockResolvedValue({ emails: [failedEmail(1, { flags })], total_count: 1 });
    expect(await listPermanentEmailFailures()).toStrictEqual([
      { createdAt: new Date('2026-12-09T11:00:00Z'), email: 'recipient@example.fr', id: uuid(1), reason },
    ]);
  });

  it('does not permanently exclude soft bounces, full mailboxes or successful deliveries', async () => {
    vi.mocked(fetchJSON).mockResolvedValue({
      emails: [failedEmail(1, { flags: ['soft_bounce', 'mailbox_full'] }), failedEmail(2, { flags: [] })],
      total_count: 2,
    });
    expect(await listPermanentEmailFailures()).toStrictEqual([]);
  });

  it('uses the creation date when the provider has no update date', async () => {
    vi.mocked(fetchJSON).mockResolvedValue({ emails: [failedEmail(1, { updated_at: null })], total_count: 1 });
    expect((await listPermanentEmailFailures())[0].createdAt).toStrictEqual(new Date('2026-09-11T12:00:00Z'));
  });

  it('skips malformed recipients across pages and logs each failed message only once', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const invalid = failedEmail(1, { mail_rcpt: 'invalid' });
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce({ emails: [invalid, failedEmail(2)], total_count: 4 })
      .mockResolvedValueOnce({ emails: [failedEmail(3, { mail_rcpt: '  ' }), failedEmail(4)], total_count: 4 })
      .mockResolvedValueOnce({ emails: [invalid], total_count: 1 })
      .mockResolvedValueOnce({ emails: [], total_count: 0 });

    expect(await listPermanentEmailFailures()).toStrictEqual(
      [2, 4].map((id) => ({
        createdAt: new Date('2026-12-09T11:00:00Z'),
        email: 'recipient@example.fr',
        id: uuid(id),
        reason: 'hardBounce',
      }))
    );
    expect(warn.mock.calls).toStrictEqual([['Scaleway TEM failures skipped due to invalid recipients', { count: 2 }]]);
  });

  it('rejects an incomplete page', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({ emails: [], total_count: 1 });
    await expect(listPermanentEmailFailures()).rejects.toThrow('incomplete failure list');
  });

  it('rejects a non-string recipient', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({ emails: [failedEmail(1, { mail_rcpt: null })], total_count: 1 });
    await expect(listPermanentEmailFailures()).rejects.toThrow();
  });

  it('propagates a failed page instead of returning partial results', async () => {
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce({ emails: [failedEmail(1)], total_count: 2 })
      .mockRejectedValueOnce(new Error('API unavailable'));
    await expect(listPermanentEmailFailures()).rejects.toThrow('API unavailable');
  });
});

describe('listEmailEvents', () => {
  it('scopes the recipient to the project and domain and displays the current status with its actual date', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({
      emails: [
        {
          created_at: '2026-12-08T10:00:00Z',
          message_id: 'message-id',
          status: 'failed',
          status_details: 'Mailbox not found',
          subject: 'Test email',
          updated_at: '2026-12-08T11:00:00Z',
        },
      ],
      total_count: 1,
    });

    expect(await listEmailEvents('recipient@example.com')).toStrictEqual([
      {
        date: '2026-12-08T11:00:00Z',
        event: 'failed',
        messageId: 'message-id',
        reason: 'Mailbox not found',
        subject: 'Test email',
      },
    ]);
    expect(fetchJSON).toHaveBeenCalledWith(expect.stringContaining('/emails'), {
      headers: { accept: 'application/json', 'X-Auth-Token': 'test-secret' },
      params: {
        domain_id: 'test-domain',
        mail_rcpt: 'recipient@example.com',
        order_by: 'created_at_desc',
        page: 1,
        page_size: 100,
        project_id: 'test-project',
        since: '2026-09-10T12:00:00.000Z',
      },
    });
  });
});

describe('unblockContact', () => {
  it('deletes every matching entry by ID and tolerates a concurrent deletion (204 bodies are not parsed as JSON)', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({ blocklists: [blocklist('first'), blocklist('second')], total_count: 2 });
    vi.mocked(fetchText)
      .mockResolvedValueOnce('')
      .mockRejectedValueOnce(new FetchError({ message: 'Not found', status: 404 }));

    expect(await unblockContact('recipient@example.com')).toStrictEqual(true);
    expect(fetchJSON).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        params: expect.objectContaining({ domain_id: 'test-domain', email: 'recipient@example.com' }),
      })
    );
    expect(vi.mocked(fetchText).mock.calls.map(([url]) => url)).toStrictEqual([
      'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/blocklists/first',
      'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/blocklists/second',
    ]);
  });

  it('returns false for an address absent from the domain blocklist', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({ blocklists: [], total_count: 0 });
    expect(await unblockContact('recipient@example.com')).toStrictEqual(false);
    expect(fetchText).not.toHaveBeenCalled();
  });

  it('propagates deletion failures so the local block is preserved', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({ blocklists: [blocklist('first')], total_count: 1 });
    vi.mocked(fetchText).mockRejectedValueOnce(new FetchError({ message: 'Forbidden', status: 403 }));
    await expect(unblockContact('recipient@example.com')).rejects.toThrow('Forbidden');
  });
});
