import { businessRules } from '@/modules/app/business-rules';
import { sendEmailTemplate } from '@/modules/email';
import { recordEmailsSent, type SentEmail } from '@/modules/email/server/audit';
import { networkPermissionCoversTerritory } from '@/modules/permissions/server/demand-access';
import type { NewDemandsNotificationFrequency } from '@/modules/users/constants';
import { kdb, sql } from '@/server/db/kysely';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';
import { processInParallel } from '@/utils/async';
import { dayjs } from '@/utils/date';

import { type DemandStatus, demandStatusGroups } from '../constants';
import { mergeLegacyValues } from './legacy-values';
import { getStuckDemandsLimit, getStuckDemandsSubject, groupStuckDemandsByAccount } from './stuck-demands';

/** Day of the week (0 = Sunday) of the weekly digest, matching the cron (Monday 10h). */
const WEEKLY_DIGEST_DAY = 1;

const newDemandsFrequency = sql<NewDemandsNotificationFrequency>`u.preferences->'notifications'->>'new_demands'`;
const pendingDemandsReminder = sql<boolean>`(u.preferences->'notifications'->>'pending_demands_reminder')::boolean`;

/** Date (day precision) at which the demand was marked as notified, null while not notified. */
const notifiedDate = sql<Date | null>`nullif(d.legacy_values->>'Notification envoyé', '')::date`;
const notNotified = sql<boolean>`${notifiedDate} is null`;

/**
 * Base : jointure (user, permission, demande) avec les filtres communs aux notifications.
 * On match strictement sur la permission réseau (`up.type` = `d.network_type`, `up.resource_id` = `d.network_id`),
 * limitée le cas échéant aux territoires de la permission (`up.territory_codes`).
 * Les demandes sans réseau, supprimées ou non validées sont écartées.
 */
const baseNotifiableQuery = () =>
  kdb
    .selectFrom('users as u')
    .innerJoin('user_permissions as up', 'up.user_id', 'u.id')
    .innerJoin('demands as d', (join) =>
      join
        .onRef('up.type', '=', 'd.network_type')
        .on(sql<boolean>`up.resource_id = d.network_id::text`)
        .on((eb) =>
          networkPermissionCoversTerritory(eb.ref('up.territory_codes'), eb.ref('d.commune_code'), eb.ref('d.arrondissement_code'))
        )
    )
    .where('u.active', '=', true)
    .where((expression) =>
      expression.not(
        expression.exists(
          expression.selectFrom('email_blocked_contacts').select('email').where('email', '=', sql<string>`lower(trim(u.email))`)
        )
      )
    )
    .where('d.validated', '=', true)
    .where('d.deleted_at', 'is', null)
    .where('d.network_id', 'is not', null)
    .where('d.network_type', 'is not', null);

/**
 * Envoie un email de relance aux gestionnaires qui ont des demandes à traiter
 * depuis plus de 7 jours sur un réseau pour lequel ils ont une permission.
 *
 * La durée est comptée depuis la réception réelle : le jour du marquage pour un compte notifié
 * quotidiennement, le lundi du récapitulatif suivant le marquage pour un compte hebdomadaire.
 */
export const notifyGestionnairesOfUnhandledDemands = async () => {
  const now = new Date();
  // first Monday on or after the marking date: + ((8 - dow) % 7) days, dow 0 = Sunday, 1 = Monday
  const receivedDate = sql<Date>`case when ${newDemandsFrequency} = 'weekly' then ${notifiedDate} + ((8 - extract(dow from ${notifiedDate})::int) % 7) else ${notifiedDate} end`;

  const recipients = await baseNotifiableQuery()
    .select(['u.id', 'u.email'])
    .distinct()
    .where(pendingDemandsReminder, '=', true)
    .where(
      receivedDate,
      '<',
      sql<Date>`${now.toISOString()}::timestamptz - ${sql.lit(`${businessRules.unhandledDemandReminderDays.value} days`)}::interval`
    )
    .where((eb) =>
      eb.or([
        eb(sql`d.legacy_values->>'Status'`, '=', ''),
        eb(sql`d.legacy_values->>'Status'`, 'is', null),
        eb(sql`d.legacy_values->>'Status'`, '=', DEMANDE_STATUS.TO_PROCESS),
      ])
    )
    .execute();

  await processInParallel(recipients, businessRules.emailSendConcurrency.value, async ({ id, email }) => {
    // one event per reminded account: one per pending demand would flood the audit log every week
    await sendEmailTemplate('demands.gestionnaire.rappel-demandes-en-attente', { email, id }, {}, { onExcluded: 'skip', userId: id });
  });

  console.info(`${recipients.length} email(s) envoyé(s) pour les vieilles demandes.`);
};

/**
 * Relance les gestionnaires sur les demandes en cours dont le statut n'a pas changé depuis plus de `stuckDemandMonths`,
 * ou dont la date du statut est inconnue (antérieure au journal d'audit) : un email par compte, tous réseaux confondus,
 * quelles que soient ses préférences de notification. Une demande y revient tant que son statut ne change pas.
 *
 * `overview` envoie l'état des lieux, lancé une seule fois à la main à la mise en place de la relance ; sinon c'est la
 * relance trimestrielle. `dryRun` compte les comptes et les demandes sans rien envoyer.
 */
export const notifyGestionnairesOfStuckDemands = async ({ dryRun = false, overview = false } = {}) => {
  const rows = await baseNotifiableQuery()
    .select((eb) => [
      'u.id',
      'u.email',
      'd.id as demand_id',
      'd.status_changed_at',
      eb.ref('d.legacy_values', '->>').key('Adresse').as('address'),
      eb.ref('d.legacy_values', '->>').key('Status').$castTo<DemandStatus>().as('status'), // the filter below only keeps in-progress statuses
      eb.cast<Date>(eb.ref('d.legacy_values', '->>').key('Date de la demande'), 'timestamptz').as('demand_date'),
    ])
    .distinct()
    .where((eb) => eb(eb.ref('d.legacy_values', '->>').key('Status'), 'in', demandStatusGroups.inProgress))
    .where((eb) => eb.or([eb('d.status_changed_at', 'is', null), eb('d.status_changed_at', '<', getStuckDemandsLimit())]))
    // oldest status first; the demands with an unknown status date are the oldest ones, by deposit date
    .orderBy('d.status_changed_at', (ob) => ob.asc().nullsFirst())
    .orderBy('demand_date')
    .orderBy('d.id')
    .execute();

  const accounts = groupStuckDemandsByAccount(rows, demandStatusGroups.inProgress);
  const emailType = overview
    ? 'demands.gestionnaire.etat-des-lieux-demandes-sans-evolution'
    : 'demands.gestionnaire.rappel-demandes-sans-evolution';

  if (!dryRun) {
    await processInParallel(accounts, businessRules.emailSendConcurrency.value, async (account) => {
      await sendEmailTemplate(
        emailType,
        { email: account.email, id: account.id },
        { ...account.digest, overview },
        // one event per reminded account: one per stuck demand would flood the audit log every quarter
        { onExcluded: 'skip', subject: getStuckDemandsSubject(account.digest.demandCount), userId: account.id }
      );
    });
  }

  const demandCount = new Set(rows.map((row) => row.demand_id)).size;
  console.info(`${accounts.length} email(s) ${dryRun ? 'à envoyer' : 'envoyé(s)'} pour ${demandCount} demande(s) sans évolution.`);
};

/**
 * Envoie un email aux gestionnaires pour les nouvelles demandes validées affectées à un réseau
 * dont ils ont la permission, selon leur préférence :
 * - quotidien : chaque exécution, les demandes pas encore notifiées ;
 * - hebdomadaire : le lundi seulement, les demandes pas encore notifiées ou notifiées (à un collègue
 *   quotidien) au cours des 7 derniers jours — chaque demande tombe ainsi dans un seul récapitulatif.
 * Marque la demande comme notifiée seulement si au moins un destinataire a été trouvé — sinon on attend
 * qu'une permission réseau soit ajoutée (idempotent, pas de boucle).
 * Chaque demande reçoit un événement `email_sent` listant les comptes réellement prévenus.
 */
export const notifyGestionnairesOfNewDemands = async () => {
  const now = new Date();
  const today = dayjs(now).tz('Europe/Paris');
  const isWeeklyDigestDay = today.day() === WEEKLY_DIGEST_DAY;
  // demands marked strictly after this date were not part of the previous digest
  const previousDigestDate = today.subtract(7, 'day').format('YYYY-MM-DD');

  const recipients = await baseNotifiableQuery()
    .select(['u.id', 'u.email'])
    .select(newDemandsFrequency.as('frequency'))
    .select(sql<string[]>`array_agg(distinct d.id)`.as('demand_ids'))
    .select(sql<string[]>`coalesce(array_agg(distinct d.id) filter (where ${notNotified}), '{}')`.as('unnotified_demand_ids'))
    .where((eb) =>
      eb.or([
        eb.and([eb(newDemandsFrequency, '=', 'daily'), eb(notNotified, '=', true)]),
        ...(isWeeklyDigestDay
          ? [
              eb.and([
                eb(newDemandsFrequency, '=', 'weekly'),
                eb.or([eb(notNotified, '=', true), eb(notifiedDate, '>', sql<Date>`${previousDigestDate}::date`)]),
              ]),
            ]
          : []),
      ])
    )
    .where((eb) =>
      eb.or([eb(sql`d.legacy_values->>'Status'`, 'is', null), eb(sql`d.legacy_values->>'Status'`, '!=', DEMANDE_STATUS.UNREALISABLE)])
    )
    .groupBy(['u.id', 'u.email', newDemandsFrequency])
    .execute();

  const newlyNotifiedDemandIds = [...new Set(recipients.flatMap((r) => r.unnotified_demand_ids))];

  if (newlyNotifiedDemandIds.length > 0) {
    await kdb
      .updateTable('demands')
      .set({
        legacy_values: mergeLegacyValues({ 'Notification envoyé': now.toDateString() }),
        updated_at: now,
      })
      .where('id', 'in', newlyNotifiedDemandIds)
      .execute();
  }

  const sentEmails: SentEmail[] = [];
  try {
    await processInParallel(recipients, businessRules.emailSendConcurrency.value, async ({ id, email, frequency, demand_ids }) => {
      const emailType =
        frequency === 'weekly'
          ? 'demands.gestionnaire.nouvelles-demandes-a-traiter-weekly'
          : 'demands.gestionnaire.nouvelles-demandes-a-traiter-daily';
      const sent = await sendEmailTemplate(
        emailType,
        { email, id },
        { frequency: frequency === 'weekly' ? 'weekly' : 'daily', nbDemands: demand_ids.length },
        { onExcluded: 'skip', trace: false }
      );
      if (!sent) {
        return;
      }
      sentEmails.push(
        ...demand_ids.map(
          (demandId): SentEmail => ({
            emailType,
            recipient: { id, message_id: sent.messageId, type: 'user' },
            trace: { demandId },
          })
        )
      );
    });
  } finally {
    // the emails already sent are traced even when a later one fails
    await recordEmailsSent(sentEmails);
  }

  console.info(`${recipients.length} email(s) envoyé(s) pour les nouvelles demandes.`);
};
