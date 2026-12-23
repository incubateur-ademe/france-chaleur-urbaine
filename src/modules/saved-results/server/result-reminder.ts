import { getCcrtTerritory, hasCcrtTerritoryCoverage } from '@/modules/chaleur-renouvelable/server/ccrt-access';
import { sendEmailTemplate } from '@/modules/email';
import { kdb, sql } from '@/server/db/kysely';
import { createLogger } from '@/server/helpers/logger';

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

const hasSubmittedDemand = async (email: string) => {
  const [classic, renewable] = await Promise.all([
    kdb
      .selectFrom('demands')
      .select('id')
      .where((expression) => expression(sql`lower(trim(${expression.ref('legacy_values')}->>'Mail'))`, '=', email))
      .limit(1)
      .executeTakeFirst(),
    kdb
      .selectFrom('demands_chaleur_renouvelable')
      .select('id')
      .where((expression) => expression(expression.fn('lower', [expression.fn('trim', ['email'])]), '=', email))
      .limit(1)
      .executeTakeFirst(),
  ]);
  return Boolean(classic || renewable);
};

/** Claims persist before SMTP: a crash or uncertain SMTP outcome must never cause a duplicate reminder. */
export const sendSavedResultReminders = async (): Promise<void> => {
  const due = await kdb
    .selectFrom('saved_results')
    .select('id')
    .where('reminder_due_at', '<=', new Date())
    .where('reminder_claimed_at', 'is', null)
    .where('reminder_cancelled_at', 'is', null)
    .where('result_sent_at', 'is not', null)
    .orderBy('reminder_due_at')
    .execute();

  for (const candidate of due) {
    const claimed = await kdb
      .updateTable('saved_results')
      .set({ reminder_claimed_at: new Date() })
      .where('id', '=', candidate.id)
      .where('reminder_due_at', '<=', new Date())
      .where('reminder_claimed_at', 'is', null)
      .where('reminder_cancelled_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    if (!claimed) {
      continue;
    }
    try {
      await kdb.transaction().execute(async (transaction) => {
        const saved = await transaction
          .selectFrom('saved_results')
          .select(['id', 'email', 'result', 'terms_accepted_at', 'cancellation_token', 'reminder_cancelled_at', 'reminder_due_at'])
          .where('id', '=', claimed.id)
          .forUpdate()
          .executeTakeFirstOrThrow();
        if (saved.reminder_cancelled_at || (await hasSubmittedDemand(saved.email))) {
          return;
        }
        // A save between the inventory and the lock postpones the still-pending reminder.
        if (saved.reminder_due_at > new Date()) {
          await transaction.updateTable('saved_results').set({ reminder_claimed_at: null }).where('id', '=', saved.id).execute();
          return;
        }
        const result = saved.result;
        const isCcrtCovered =
          result.kind === 'renewable' &&
          (await hasCcrtTerritoryCoverage(await getCcrtTerritory(result.cityCode, null, { lat: result.latitude, lon: result.longitude })));
        const sent = await sendEmailTemplate(
          'resultats.demandeur.rappel-resultat',
          { email: saved.email },
          {
            cancellationToken: saved.cancellation_token,
            isCcrtCovered,
            reminder: true,
            result,
            savedAt: saved.terms_accepted_at.toISOString(),
          },
          {
            onExcluded: 'skip',
            savedResultId: saved.id,
            subject:
              result.kind === 'heat-network'
                ? result.distanceCategory === 'far'
                  ? '[France Chaleur Urbaine] D’autres solutions de chauffage renouvelable pour votre immeuble'
                  : '[France Chaleur Urbaine] Où en est votre projet de raccordement ?'
                : '[France Chaleur Urbaine] Où en est votre projet de chauffage renouvelable ?',
          }
        );
        if (sent) {
          await transaction.updateTable('saved_results').set({ reminder_sent_at: new Date() }).where('id', '=', saved.id).execute();
        }
      });
    } catch (error) {
      logger.error('Saved result reminder failed; no automatic retry to avoid duplicate delivery', {
        error,
        saved_result_id: candidate.id,
      });
      throw error;
    }
  }
};
