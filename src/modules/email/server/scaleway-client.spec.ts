import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { serverConfig } from '@/server/config';
import { FetchError, fetchJSON, fetchText } from '@/utils/network';

import { isScalewayConfigured, listAllBlockedContacts, listEmailEvents, unblockContact } from './scaleway-client';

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

describe('listAllBlockedContacts', () => {
  it('paginates, excludes expired blocks and preserves UTC dates and manual reasons', async () => {
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce({
        blocklists: [blocklist('first'), blocklist('expired', { ends_at: '2026-12-09T12:00:00Z' })],
        total_count: 3,
      })
      .mockResolvedValueOnce({ blocklists: [blocklist('manual', { custom: true })], total_count: 3 });

    expect(await listAllBlockedContacts()).toStrictEqual([
      { blockedAt: '2026-09-01T12:00:00Z', email: 'recipient@example.com', reason: { code: 'mailbox_not_found' } },
      { blockedAt: '2026-09-01T12:00:00Z', email: 'recipient@example.com', reason: { code: 'manual' } },
    ]);
    expect(fetchJSON).toHaveBeenLastCalledWith(expect.stringContaining('/blocklists'), {
      headers: { accept: 'application/json', 'X-Auth-Token': 'test-secret' },
      params: { domain_id: 'test-domain', email: undefined, order_by: 'created_at_desc', page: 2, page_size: 100 },
    });
  });

  it('rejects malformed or incomplete lists instead of returning an empty mirror', async () => {
    vi.mocked(fetchJSON).mockResolvedValueOnce({ total_count: 1 });
    await expect(listAllBlockedContacts()).rejects.toThrow();
    vi.mocked(fetchJSON).mockResolvedValueOnce({ blocklists: [], total_count: 1 });
    await expect(listAllBlockedContacts()).rejects.toThrow('incomplete blocklist');
  });

  it('propagates a failed page instead of returning a partial mirror', async () => {
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce({ blocklists: [blocklist('first')], total_count: 2 })
      .mockRejectedValueOnce(new Error('API unavailable'));
    await expect(listAllBlockedContacts()).rejects.toThrow('API unavailable');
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
