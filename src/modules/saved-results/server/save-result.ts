import { businessRules } from '@/modules/app/business-rules';
import { heatingModeLabels } from '@/modules/chaleur-renouvelable/constants';
import { sendEmailTemplate } from '@/modules/email';
import { kdb, sql } from '@/server/db/kysely';
import { getCityEligilityStatus, getEligilityStatus } from '@/server/services/addresseInformation';
import { classifyConnectionDistance } from '@/services/eligibility';

import type { SavedResultInput, SavedResultSnapshot, SaveResultInput } from '../constants';
import { getResultEmailDetails } from '../email-details';

const resolveResult = async (result: SavedResultInput): Promise<SavedResultSnapshot> => {
  if (result.kind === 'renewable') {
    const { solutionIds, ...simulation } = result;
    return { ...simulation, solutions: [...new Set(solutionIds.map((id) => heatingModeLabels[id]))] };
  }
  if (result.isCity) {
    return { ...result, cityNetwork: await getCityEligilityStatus(result.address), distanceCategory: 'far', isCity: true };
  }
  const network = await getEligilityStatus(result.latitude, result.longitude);
  return {
    ...result,
    isCity: false,
    ...classifyConnectionDistance(network.distance, result.cityCode.startsWith('75')),
    network,
  };
};

/** Each successful save replaces the snapshot, never a previous cancellation or reminder claim. */
export const saveResult = async (input: SaveResultInput): Promise<void> => {
  const result = await resolveResult(input.result);
  const now = new Date();
  const reminderDueAt = new Date(now.getTime() + businessRules.savedResultReminderDays.value * 24 * 60 * 60 * 1000);
  const snapshot = {
    reminder_due_at: reminderDueAt,
    result: JSON.stringify(result),
    terms_accepted_at: now,
  };
  // Allocate a stable token without replacing a previous successful save during SMTP.
  const saved = await kdb
    .insertInto('saved_results')
    .values({ ...snapshot, email: input.email })
    .onConflict((conflict) => conflict.column('email').doUpdateSet({ email: input.email }))
    .returning(['id', 'cancellation_token', sql<string>`clock_timestamp()::text`.as('version')])
    .executeTakeFirstOrThrow();

  const sent = await sendEmailTemplate(
    'resultats.demandeur.envoi-resultat',
    { email: input.email },
    { cancellationToken: saved.cancellation_token, result, savedAt: now.toISOString() },
    { onExcluded: 'skip', savedResultId: saved.id, subject: getResultEmailDetails(result).subject }
  );
  // PostgreSQL retains microseconds, even for requests received in the same millisecond.
  await kdb
    .updateTable('saved_results')
    .set({ ...snapshot, result_sent_at: sent ? now : null, updated_at: saved.version })
    .where('id', '=', saved.id)
    .where('updated_at', '<=', sql<Date>`${saved.version}::timestamptz`)
    .execute();
};
