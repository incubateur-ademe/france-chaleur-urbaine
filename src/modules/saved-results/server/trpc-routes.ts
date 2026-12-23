import { businessRules } from '@/modules/app/business-rules';
import { route, router } from '@/modules/trpc/server';

import { zCancelResultReminder, zSaveResult } from '../constants';
import { cancelResultReminder } from './result-reminder';
import { saveResult } from './save-result';

export const savedResultsRouter = router({
  cancelReminder: route.input(zCancelResultReminder).mutation(({ input }) => cancelResultReminder(input.token)),
  save: route
    .meta({ rateLimit: { limit: businessRules.savedResultEmailsPerHour.value, windowMs: 60 * 60 * 1000 } })
    .input(zSaveResult)
    .mutation(({ input }) => saveResult(input)),
});
