import * as Sentry from '@sentry/nextjs';
import { CronJob } from 'cron';

import {
  notifyCcrtOfNewDemands,
  notifyCcrtOfStuckDemands,
  notifyCcrtOfUnhandledDemands,
} from '@/modules/chaleur-renouvelable/server/ccrt-notifications';
import { purgeOldConversionEventIps } from '@/modules/conversion-tracking/server/service';
import { sendContactChecks } from '@/modules/demand-contact-check/server/demandeur-contact-check';
import {
  notifyGestionnairesOfNewDemands,
  notifyGestionnairesOfStuckDemands,
  notifyGestionnairesOfUnhandledDemands,
} from '@/modules/demands/server/manager-notifications';
import { collectEmailDeliveryFailures } from '@/modules/email/server/deliverability-service';
import { purgeOrphanFiles } from '@/modules/files/server/service';
import { type CronName, cronDefinitions } from '@/modules/jobs/cron.config';
import { parentLogger } from '@/server/helpers/logger';
import { dayjs } from '@/utils/date';

import '@root/sentry.server.config';

import { aggregateMonthlyStats } from './aggregateMonthlyStats';

const logger = parentLogger.child({ module: 'cron' });

/**
 * Runs a handler scheduled on every occurrence of a weekday in a month on the first one only: the cron library cannot
 * express « first Tuesday of the month » (a day of month and a day of week in one expression are ORed).
 */
const onFirstWeekOfMonth = (handler: () => Promise<unknown>) => async () => {
  if (dayjs().tz('Europe/Paris').date() <= 7) {
    await handler();
  }
};

// Handlers bound by name to the definitions in cron.config.ts (kept separate so the metadata stays client-safe).
const cronHandlers: Record<CronName, () => Promise<unknown>> = {
  aggregateMonthlyStats,
  collectEmailDeliveryFailures,
  notifyCcrtOfNewDemands,
  notifyCcrtOfStuckDemands: onFirstWeekOfMonth(notifyCcrtOfStuckDemands),
  notifyCcrtOfUnhandledDemands,
  notifyGestionnairesOfNewDemands,
  notifyGestionnairesOfStuckDemands: onFirstWeekOfMonth(() => notifyGestionnairesOfStuckDemands()),
  notifyGestionnairesOfUnhandledDemands,
  purgeOldConversionEventIps: () => purgeOldConversionEventIps(),
  purgeOrphanFiles,
  sendContactChecks,
};

export function registerCrons() {
  cronDefinitions.forEach((cron) => scheduleCron(cron));
}

function scheduleCron({ name, schedule }: (typeof cronDefinitions)[number]): CronJob {
  const handler = cronHandlers[name];
  logger.info('cron registered', { cron: name, schedule });
  return CronJob.from({
    cronTime: schedule,
    onTick: async () => {
      const startedAt = Date.now();
      logger.info('cron start', { cron: name });
      try {
        await handler();
        logger.info('cron done', { cron: name, duration_ms: Date.now() - startedAt });
      } catch (err) {
        Sentry.captureException(err, { tags: { cron: name } });
        logger.error('cron failed', { cron: name, duration_ms: Date.now() - startedAt, err });
      }
    },
    start: true,
    timeZone: 'Europe/Paris',
  });
}
