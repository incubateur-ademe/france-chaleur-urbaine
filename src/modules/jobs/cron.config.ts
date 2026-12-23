import { businessRules } from '@/modules/app/business-rules';

/**
 * Metadata of the scheduled cron jobs, without any handler import so it can be
 * used client-side (admin workflow documentation). The handlers are bound to
 * these definitions by name in src/server/cron/cron.ts.
 */
export type CronDefinition = {
  name: string;
  /** cron expression, Europe/Paris timezone */
  schedule: string;
  /** human-readable schedule, in French */
  scheduleLabel: string;
  /** French description of what the cron does, displayed in the admin documentation */
  description: string;
};

export const cronDefinitions = [
  {
    description:
      'Collecte les rejets définitifs des emails Scaleway TEM et ajoute les adresses concernées à la liste locale d’exclusion permanente, sans rétablir les blocages explicitement levés pour un incident déjà traité.',
    name: 'collectEmailDeliveryFailures',
    schedule: '00 07 * * *',
    scheduleLabel: 'Tous les jours, 7h00',
  },
  {
    description:
      'Prévient les gestionnaires des nouvelles demandes validées affectées à un réseau de leur périmètre, selon leur préférence : chaque jour ouvré (quotidien) ou le lundi seulement, en un récapitulatif de la semaine (hebdomadaire). Marque les demandes comme notifiées seulement si au moins un destinataire existe.',
    name: 'notifyGestionnairesOfNewDemands',
    schedule: '00 10 * * 1-5',
    scheduleLabel: 'Lundi à vendredi, 10h00',
  },
  {
    description: `Relance les gestionnaires sur les demandes « À traiter » reçues depuis plus de ${businessRules.unhandledDemandReminderDays.display} (jour de la notification quotidienne, ou lundi du récapitulatif hebdomadaire), si la préférence « Rappel des demandes en attente » est activée.`,
    name: 'notifyGestionnairesOfUnhandledDemands',
    schedule: '55 9 * * 2',
    scheduleLabel: 'Mardi, 9h55',
  },
  {
    description:
      "Prévient les CCRT des nouvelles demandes d'accompagnement chaleur renouvelable validées sur un territoire de leur périmètre, selon leur préférence : chaque jour ouvré (quotidien, un email détaillé par demande) ou le lundi seulement, en un récapitulatif de la semaine (hebdomadaire). Marque les demandes comme notifiées seulement si au moins un destinataire existe.",
    name: 'notifyCcrtOfNewDemands',
    schedule: '10 10 * * 1-5',
    scheduleLabel: 'Lundi à vendredi, 10h10',
  },
  {
    description: `Relance les CCRT sur les demandes d'accompagnement « À traiter » reçues depuis plus de ${businessRules.unhandledDemandReminderDays.display} (jour de la notification quotidienne, ou lundi du récapitulatif hebdomadaire), si la préférence « Rappel des demandes en attente » est activée.`,
    name: 'notifyCcrtOfUnhandledDemands',
    schedule: '50 9 * * 2',
    scheduleLabel: 'Mardi, 9h50',
  },
  {
    description: `Relance les gestionnaires sur les demandes de raccordement en cours (ni « À traiter », ni closes) dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display}, quelles que soient leurs préférences de notification : un email par compte, tous réseaux confondus. Une demande y revient chaque trimestre tant que son statut ne change pas.`,
    name: 'notifyGestionnairesOfStuckDemands',
    // the cron library ORs the day of month and the day of week: every Tuesday fires, the handler only runs on the first one
    schedule: '45 9 * 1,4,7,10 2',
    scheduleLabel: 'Premier mardi de janvier, avril, juillet et octobre, 9h45',
  },
  {
    description: `Relance les CCRT sur les demandes d'accompagnement en cours (ni « À traiter », ni closes) dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display}, quelles que soient leurs préférences de notification : un email par compte, tous territoires confondus. Une demande y revient chaque trimestre tant que son statut ne change pas.`,
    name: 'notifyCcrtOfStuckDemands',
    // same schedule trick as `notifyGestionnairesOfStuckDemands`
    schedule: '40 9 * 1,4,7,10 2',
    scheduleLabel: 'Premier mardi de janvier, avril, juillet et octobre, 9h40',
  },
  {
    description: `Demande aux demandeurs s'ils ont bien été contactés, ${businessRules.contactCheckDelayDays.display} après le premier passage de leur demande au statut « Recontacté pour étude » (raccordement) ou « Recontacté pour premier échange » (accompagnement). Un seul email par demande ; rien n'est envoyé si la demande est revenue à « À traiter », a été refusée, n'a pas de réseau affecté (raccordement), a été déposée plus de ${businessRules.contactCheckMaxDemandAgeMonths.display} avant sa prise en charge, ou si le demandeur a déjà répondu.`,
    name: 'sendContactChecks',
    schedule: '05 10 * * 1-5',
    scheduleLabel: 'Lundi à vendredi, 10h05',
  },
  {
    description: 'Agrège les statistiques du mois précédent (Matomo + base) dans la table matomo_stats.',
    name: 'aggregateMonthlyStats',
    schedule: '15 08 1 * *',
    scheduleLabel: 'Le 1er du mois, 8h15',
  },
  {
    description: `Purge les IP et user-agents des événements de conversion et des simulations chaleur renouvelable de plus de ${businessRules.conversionIpRetentionDays.display}, ainsi que l'adresse et l'identifiant de bâtiment de ces simulations (anti-abus et débogage, rétention courte ; le domaine est conservé).`,
    name: 'purgeOldConversionEventIps',
    schedule: '30 03 * * *',
    scheduleLabel: 'Tous les jours, 3h30',
  },
  {
    description: `Supprime les fichiers déposés depuis plus de ${businessRules.uploadedFileOrphanRetentionHours.display} qui ne sont rattachés à aucune demande (formulaire abandonné avant envoi).`,
    name: 'purgeOrphanFiles',
    schedule: '45 03 * * *',
    scheduleLabel: 'Tous les jours, 3h45',
  },
] as const satisfies readonly CronDefinition[];

export type CronName = (typeof cronDefinitions)[number]['name'];
