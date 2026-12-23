import { businessRules } from '@/modules/app/business-rules';

import { Timeline, type TimelineTrack } from './Timeline';

/**
 * Life of a renewable-heat accompaniment demand as events, by who triggers them, with the emails each one sends.
 * The FCU team first decides what becomes of the demand (publish, archive or transfer), then the CCRT follow it.
 */
const tracks: TimelineTrack[] = [
  {
    branches: [
      {
        branches: [
          {
            events: [
              { actor: 'ccrt', label: 'Passage à « Recontacté pour premier échange »' },
              {
                actor: 'automatique',
                emails: [
                  {
                    emailType: 'demands.demandeur.verification-contact-chaleur-renouvelable',
                    label: 'Vérification du contact',
                    to: 'demandeur',
                  },
                ],
                label: `${businessRules.contactCheckDelayDays.display} plus tard`,
              },
              {
                actor: 'demandeur',
                emails: [{ emailType: 'demands.ccrt.demandeur-non-contacte', label: 'Demandeur non recontacté', to: 'ccrt' }],
                label: 'Réponse « non, pas encore contacté »',
              },
            ],
          },
          {
            events: [
              {
                actor: 'automatique',
                emails: [
                  {
                    emailType: 'demands.ccrt.rappel-demandes-en-attente',
                    label: 'Rappel demandes en attente',
                    to: 'ccrt',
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
                    emailType: 'demands.ccrt.rappel-demandes-sans-evolution',
                    label: 'Demandes sans évolution',
                    to: 'ccrt',
                  },
                ],
                label: `Chaque trimestre : demandes en cours au statut inchangé depuis plus de ${businessRules.stuckDemandMonths.display}`,
              },
            ],
          },
          {
            events: [
              {
                actor: 'ccrt',
                emails: [{ emailType: 'demands.demandeur.message-gestionnaire', label: 'Message libre', to: 'demandeur' }],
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
          { actor: 'admin', label: 'Validation' },
          {
            alternatives: [
              {
                actor: 'automatique',
                emails: [
                  {
                    emailType: 'demands.ccrt.nouvelle-demande-chaleur-renouvelable',
                    label: "Nouvelle demande d'accompagnement (quotidien)",
                    to: 'ccrt',
                  },
                ],
                label: 'Chaque jour ouvré : nouvelles demandes (notification quotidienne)',
              },
              {
                actor: 'automatique',
                emails: [
                  {
                    emailType: 'demands.ccrt.nouvelles-demandes-a-traiter-weekly',
                    label: "Nouvelles demandes d'accompagnement (hebdomadaire)",
                    to: 'ccrt',
                  },
                ],
                label: 'Le lundi : demandes de la semaine (notification hebdomadaire)',
              },
            ],
          },
        ],
      },
      {
        events: [
          {
            actor: 'admin',
            emails: [{ emailType: 'demands.demandeur.archivage-chaleur-renouvelable', label: 'Archivage de la demande', to: 'demandeur' }],
            label: 'Archivage',
          },
        ],
      },
      {
        events: [
          {
            actor: 'admin',
            emails: [{ emailType: 'demands.demandeur.transfert-chaleur-renouvelable', label: 'Transfert de la demande', to: 'demandeur' }],
            label: 'Transfert vers un réseau de chaleur',
          },
        ],
      },
    ],
    events: [
      {
        actor: 'demandeur',
        emails: [
          {
            emailType: 'demands.demandeur.confirmation-demande-chaleur-renouvelable',
            label: "Confirmation de demande d'accompagnement",
            to: 'demandeur',
          },
        ],
        label: 'Dépôt de la demande',
      },
    ],
    title: "Le parcours d'une demande d'accompagnement chaleur renouvelable",
  },
];

/**
 * Timeline of an accompaniment demand for the renewable-heat page: who does what, and which emails leave in which case.
 */
export function CcrtDemandEmailTimeline() {
  return <Timeline tracks={tracks} />;
}
