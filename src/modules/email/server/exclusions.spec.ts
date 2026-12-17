import { describe, expect, it, vi } from 'vitest';

import { EmailExcludedError, skipExcludedEmail } from './exclusions';

describe('skipExcludedEmail', () => {
  it('continues a batch past an excluded recipient without reaching the sent audit', async () => {
    const sent = vi.fn();
    const send = skipExcludedEmail(async (email: string) => {
      if (email === 'blocked@test.local') {
        throw new EmailExcludedError();
      }
      sent(email);
    });
    await send('blocked@test.local');
    await send('allowed@test.local');
    expect(sent.mock.calls).toStrictEqual([['allowed@test.local']]);
  });

  it('propagates other failures', async () => {
    const send = skipExcludedEmail(async () => {
      throw new Error('SMTP failure');
    });
    await expect(send(undefined)).rejects.toThrow('SMTP failure');
  });
});
