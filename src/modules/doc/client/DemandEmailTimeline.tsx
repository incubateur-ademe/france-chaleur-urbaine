import { businessRules } from '@/modules/app/business-rules';

import { Timeline, type TimelineTrack } from './Timeline';

/** Life of a connection demand as events, by who triggers them, with the emails each one sends and the cases they depend on. */
const tracks: TimelineTrack[] = [
  {
    branches: [
      {
        events: [
          {
            actor: 'gestionnaire',
            label: 'Passage à « Recontacté pour étude »',
          },
          {
            actor: 'automatique',
            emails: [
              {
                emailType: 'demands.demandeur.verification-contact',
                label: 'Vérification du contact',
                to: 'demandeur',
              },
            ],
            label: `${businessRules.contactCheckDelayDays.display} plus tard`,
          },
          {
            actor: 'demandeur',
            emails: [
              {
                emailType: 'demands.gestionnaire.demandeur-non-contacte',
                label: 'Demandeur non contacté',
                to: 'gestionnaire',
              },
            ],
            label: 'Réponse « non, pas encore contacté »',
          },
        ],
      },
      {
        events: [
          {
            actor: 'gestionnaire',
            emails: [
              {
                emailType: 'demands.demandeur.raccordement-non-realisable',
                label: 'Raccordement non réalisable',
                to: 'demandeur',
              },
            ],
            label: 'Passage à « Non réalisable »',
          },
        ],
      },
      {
        events: [
          {
            actor: 'automatique',
            emails: [
              {
                emailType: 'demands.gestionnaire.rappel-demandes-en-attente',
                label: 'Rappel demandes en attente',
                to: 'gestionnaire',
              },
            ],
            label: `Le mardi : demandes « À traiter » depuis plus de ${businessRules.unhandledDemandReminderDays.display} (rappel activé)`,
          },
        ],
      },
      {
        events: [
          {
            actor: 'automatique',
            emails: [
              {
                emailType: 'demands.gestionnaire.rappel-demandes-sans-evolution',
                label: 'Demandes sans évolution',
                to: 'gestionnaire',
              },
            ],
            label: `Chaque trimestre : demandes en cours au statut inchangé depuis plus de ${businessRules.stuckDemandMonths.display}`,
          },
        ],
      },
      {
        events: [
          {
            actor: 'gestionnaire',
            emails: [{ emailType: 'demands.demandeur.message-gestionnaire', label: 'Message libre du gestionnaire', to: 'demandeur' }],
            label: 'Message au demandeur',
          },
        ],
      },
      {
        events: [
          {
            actor: 'demandeur',
            emails: [{ emailType: 'demands.demandeur.suivi-demande', label: 'Suivi de demande', to: 'demandeur' }],
            label: 'Demande de suivi',
          },
        ],
      },
    ],
    events: [
      {
        actor: 'demandeur',
        emails: [
          {
            emailType: 'demands.demandeur.confirmation-demande',
            label: 'Confirmation de demande',
            to: 'demandeur',
          },
        ],
        label: 'Dépôt de la demande',
      },
      { actor: 'admin', label: 'Validation' },
      {
        alternatives: [
          {
            actor: 'automatique',
            emails: [
              {
                emailType: 'demands.gestionnaire.nouvelles-demandes-a-traiter-daily',
                label: 'Nouvelles demandes à traiter (quotidien)',
                to: 'gestionnaire',
              },
            ],
            label: 'Chaque jour ouvré : nouvelles demandes (notification quotidienne)',
          },
          {
            actor: 'automatique',
            emails: [
              {
                emailType: 'demands.gestionnaire.nouvelles-demandes-a-traiter-weekly',
                label: 'Nouvelles demandes à traiter (hebdomadaire)',
                to: 'gestionnaire',
              },
            ],
            label: 'Le lundi : demandes de la semaine (notification hebdomadaire)',
          },
        ],
      },
    ],
    title: "Le parcours d'une demande de raccordement",
  },
];

/**
 * Timelines of a connection demand for the lifecycle page: who does what, and which emails leave in which case.
 */
export function DemandEmailTimeline() {
  return <Timeline tracks={tracks} />;
}
