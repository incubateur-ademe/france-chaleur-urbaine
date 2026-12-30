import { isCcrtHousingEligible } from '@/modules/chaleur-renouvelable/constants';
import { getCcrtTerritory, hasCcrtTerritoryCoverage } from '@/modules/chaleur-renouvelable/server/ccrt-access';
import { sendEmailTemplate } from '@/modules/email';
import { kdb, sql } from '@/server/db/kysely';
import { createLogger } from '@/server/helpers/logger';

import { getResultEmailDetails } from '../email-details';

const logger = createLogger('saved-results');

/** Neutral, idempotent reply, including for an unknown or already cancelled token. */
export const cancelResultReminder = async (token: string): Promise<void> => {
  await kdb
    .updateTable('saved_results')
    .set({ reminder_cancelled_at: new Date() })
    .where('cancellation_token', '=', token)
    .where('reminder_cancelled_at', 'is', null)
    .execute();
};

const hasSubmittedDemand = async (email: string, since: Date) => {
  const [classic, renewable] = await Promise.all([
    kdb
      .selectFrom('demands')
      .select('id')
      .where((expression) => expression(sql`lower(trim(${expression.ref('legacy_values')}->>'Mail'))`, '=', email))
      .where('created_at', '>=', since)
      .limit(1)
      .executeTakeFirst(),
    kdb
      .selectFrom('demands_chaleur_renouvelable')
      .select('id')
      .where((expression) => expression(expression.fn('lower', [expression.fn('trim', ['email'])]), '=', email))
      .where('created_at', '>=', since)
      .limit(1)
      .executeTakeFirst(),
  ]);
  return Boolean(classic || renewable);
};

const getDueResults = () =>
  kdb
    .selectFrom('saved_results')
    .select(['id', 'email', 'result', 'terms_accepted_at', 'cancellation_token'])
    .where('reminder_due_at', '<=', new Date())
    .where('reminder_claimed_at', 'is', null)
    .where('reminder_cancelled_at', 'is', null)
    .where('result_sent_at', 'is not', null)
    .orderBy('reminder_due_at')
    .execute();

export const sendSavedResultReminders = async (): Promise<void> => {
  const due = await getDueResults();
  const errors: unknown[] = [];
  for (const candidate of due) {
    try {
      await sendReminder(candidate);
    } catch (error) {
      logger.error('Saved result reminder failed', { saved_result_id: candidate.id });
      errors.push(error);
    }
  }
  if (errors.length) {
    throw new AggregateError(errors, `Failed to process ${errors.length} saved result reminder(s)`);
  }
};

async function sendReminder(saved: Awaited<ReturnType<typeof getDueResults>>[number]) {
  const { result } = saved;
  const isCcrtDemandEligible =
    result.kind === 'renewable' &&
    result.solutions.length > 0 &&
    isCcrtHousingEligible(result.buildingType) &&
    (await hasCcrtTerritoryCoverage(await getCcrtTerritory(result.cityCode, null, { lat: result.latitude, lon: result.longitude })));
  const hasDemand = await hasSubmittedDemand(saved.email, saved.terms_accepted_at);

  // Claim only after preparation, so a failed lookup can be retried on the next run.
  const claimed = await kdb
    .updateTable('saved_results')
    .set({ reminder_claimed_at: new Date() })
    .where('id', '=', saved.id)
    .where('result_sent_at', 'is not', null)
    .where('reminder_due_at', '<=', new Date())
    .where('reminder_claimed_at', 'is', null)
    .where('reminder_cancelled_at', 'is', null)
    .returning('id')
    .executeTakeFirst();
  if (!claimed || hasDemand) {
    return;
  }
  const sent = await sendEmailTemplate(
    'resultats.demandeur.rappel-resultat',
    { email: saved.email },
    {
      cancellationToken: saved.cancellation_token,
      isCcrtDemandEligible,
      reminder: true,
      result,
      savedAt: saved.terms_accepted_at.toISOString(),
    },
    {
      onExcluded: 'skip',
      savedResultId: saved.id,
      subject: getResultEmailDetails(result, true, isCcrtDemandEligible).subject,
    }
  );
  if (sent) {
    await kdb.updateTable('saved_results').set({ reminder_sent_at: new Date() }).where('id', '=', saved.id).execute();
  }
}
