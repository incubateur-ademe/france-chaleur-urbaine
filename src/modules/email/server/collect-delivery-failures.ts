import '@/load-env';

import { kdb } from '@/server/db/kysely';
import { logger } from '@/server/helpers/logger';

import { collectEmailDeliveryFailures } from './deliverability-service';

/** One-shot entry point for the host's systemd service, using the deployed container's configuration. */
void (async () => {
  try {
    const result = await collectEmailDeliveryFailures();
    if (result.skipped) {
      throw new Error('Scaleway TEM API configuration is required for scheduled delivery collection');
    }
  } catch (error) {
    logger.error('scheduled email delivery collection failed', { error });
    process.exitCode = 1;
  } finally {
    await kdb.destroy();
  }
})();
