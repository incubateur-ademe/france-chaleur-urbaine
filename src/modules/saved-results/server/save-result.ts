import { businessRules } from '@/modules/app/business-rules';
import { heatingModeLabels } from '@/modules/chaleur-renouvelable/constants';
import { sendEmailTemplate } from '@/modules/email';
import { kdb } from '@/server/db/kysely';
import { getCityEligilityStatus, getEligilityStatus } from '@/server/services/addresseInformation';
import { classifyConnectionDistance } from '@/services/eligibility';

import type { SavedResultInput, SavedResultSnapshot, SaveResultInput } from '../constants';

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
  await kdb.transaction().execute(async (transaction) => {
    // The unique email constraint serializes concurrent saves, cancellations and reminders on the same row.
    const saved = await transaction
      .insertInto('saved_results')
      .values({
        email: input.email,
        reminder_due_at: reminderDueAt,
        result: JSON.stringify(result),
        terms_accepted_at: now,
      })
      .onConflict((conflict) =>
        conflict.column('email').doUpdateSet({
          reminder_due_at: reminderDueAt,
          result: JSON.stringify(result),
          terms_accepted_at: now,
          updated_at: now,
        })
      )
      .returning(['id', 'cancellation_token'])
      .executeTakeFirstOrThrow();

    const sent = await sendEmailTemplate(
      'resultats.demandeur.envoi-resultat',
      { email: input.email },
      {
        cancellationToken: saved.cancellation_token,
        result,
        savedAt: now.toISOString(),
      },
      {
        onExcluded: 'skip',
        savedResultId: saved.id,
        subject: `[France Chaleur Urbaine] Votre résultat pour le ${result.address}`,
      }
    );
    await transaction
      .updateTable('saved_results')
      .set({ result_sent_at: sent ? now : null })
      .where('id', '=', saved.id)
      .execute();
  });
};
