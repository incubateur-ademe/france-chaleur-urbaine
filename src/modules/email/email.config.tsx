import { render } from 'react-email';

import { businessRules } from '@/modules/app/business-rules';
import type { EmailTrigger } from '@/modules/email/constants';
import type { EmailScenarios } from '@/modules/email/scenarios';
import { ObjectEntries, ObjectKeys } from '@/utils/typescript';

import OuvertureEspaceCcrt, { scenarios as ouvertureEspaceCcrtScenarios } from './templates/auth/ccrt/ouverture-espace';
import OuvertureEspaceGestionnaire, { scenarios as ouvertureEspaceScenarios } from './templates/auth/gestionnaire/ouverture-espace';
import ConfirmationInscription, {
  scenarios as confirmationInscriptionScenarios,
} from './templates/auth/utilisateur/confirmation-inscription';
import DoubleAuthentificationActivee, {
  scenarios as doubleAuthentificationActiveeScenarios,
} from './templates/auth/utilisateur/double-authentification-activee';
import DoubleAuthentificationReinitialisee, {
  scenarios as doubleAuthentificationReinitialiseeScenarios,
} from './templates/auth/utilisateur/double-authentification-reinitialisee';
import ReinitialisationMotDePasse, {
  scenarios as reinitialisationMotDePasseScenarios,
} from './templates/auth/utilisateur/reinitialisation-mot-de-passe';
import DemandesSansEvolutionCcrt, {
  scenarios as demandesSansEvolutionCcrtScenarios,
} from './templates/demands/ccrt/demandes-sans-evolution';
import DemandeurNonContacteCcrt, { scenarios as demandeurNonContacteCcrtScenarios } from './templates/demands/ccrt/demandeur-non-contacte';
import NouvelleDemandeChaleurRenouvelable, {
  scenarios as nouvelleDemandeChaleurRenouvelableScenarios,
} from './templates/demands/ccrt/nouvelle-demande-chaleur-renouvelable';
import NouvellesDemandesATraiterCcrtWeekly, {
  scenarios as nouvellesDemandesATraiterCcrtWeeklyScenarios,
} from './templates/demands/ccrt/nouvelles-demandes-a-traiter-weekly';
import RappelDemandesEnAttenteCcrt, {
  scenarios as rappelDemandesEnAttenteCcrtScenarios,
} from './templates/demands/ccrt/rappel-demandes-en-attente';
import ArchivageChaleurRenouvelable, {
  scenarios as archivageChaleurRenouvelableScenarios,
} from './templates/demands/demandeur/archivage-chaleur-renouvelable';
import ConfirmationDemande, { scenarios as confirmationDemandeScenarios } from './templates/demands/demandeur/confirmation-demande';
import ConfirmationDemandeChaleurRenouvelable, {
  scenarios as confirmationDemandeChaleurRenouvelableScenarios,
} from './templates/demands/demandeur/confirmation-demande-chaleur-renouvelable';
import MessageGestionnaire, { scenarios as messageGestionnaireScenarios } from './templates/demands/demandeur/message-gestionnaire';
import RaccordementNonRealisable, {
  scenarios as raccordementNonRealisableScenarios,
} from './templates/demands/demandeur/raccordement-non-realisable';
import SuiviDemande, { scenarios as suiviDemandeScenarios } from './templates/demands/demandeur/suivi-demande';
import TransfertChaleurRenouvelable, {
  scenarios as transfertChaleurRenouvelableScenarios,
} from './templates/demands/demandeur/transfert-chaleur-renouvelable';
import VerificationContact, { scenarios as verificationContactScenarios } from './templates/demands/demandeur/verification-contact';
import VerificationContactChaleurRenouvelable, {
  scenarios as verificationContactChaleurRenouvelableScenarios,
} from './templates/demands/demandeur/verification-contact-chaleur-renouvelable';
import DemandesSansEvolution, {
  overviewScenarios as demandesSansEvolutionOverviewScenarios,
  reminderScenarios as demandesSansEvolutionReminderScenarios,
} from './templates/demands/gestionnaire/demandes-sans-evolution';
import DemandeurNonContacte, { scenarios as demandeurNonContacteScenarios } from './templates/demands/gestionnaire/demandeur-non-contacte';
import NouvellesDemandesATraiter, {
  dailyScenarios as nouvellesDemandesATraiterDailyScenarios,
  weeklyScenarios as nouvellesDemandesATraiterWeeklyScenarios,
} from './templates/demands/gestionnaire/nouvelles-demandes-a-traiter';
import RappelDemandesEnAttente, {
  scenarios as rappelDemandesEnAttenteScenarios,
} from './templates/demands/gestionnaire/rappel-demandes-en-attente';
import AccuseReceptionModificationReseau, {
  scenarios as accuseReceptionModificationReseauScenarios,
} from './templates/reseaux/demandeur/accuse-reception';
import DemandeModificationReseauAcceptee, {
  scenarios as demandeModificationReseauAccepteeScenarios,
} from './templates/reseaux/demandeur/demande-acceptee';

/**
 * Définition d'un modèle d'email. Le générique `C` lie le composant React
 * à ses scénarios (props pré-paramétrées) — passer un mauvais jeu de props
 * dans `scenarios` est rejeté à la compilation.
 */
type EmailDefinition<C extends React.ComponentType<any>> = {
  Component: C;
  scenarios: EmailScenarios<C>;
  label: string;
  description: string;
  subject: string;
  preview: string;
  trigger: EmailTrigger;
};

/**
 * Contrainte récursive qui force chaque entrée du registre à être une
 * `EmailDefinition<C>` cohérente : `scenarios` doit matcher les props du
 * `Component` de la même entrée, sinon TypeScript rejette à la compilation.
 */
type EmailRegistry<T> = {
  [K in keyof T]: T[K] extends { Component: infer C extends React.ComponentType<any> } ? EmailDefinition<C> : never;
};

/**
 * Helper pour déclarer le registre des emails en une fois, avec inférence
 * fine du type de chaque composant (pour valider statiquement la cohérence
 * `Component` ↔ `scenarios`) et préservation des clés littérales.
 */
function defineEmails<const T extends EmailRegistry<T>>(emails: T): T {
  return emails;
}

/**
 * Registre central des modèles d'emails de l'application.
 *
 * Chaque entrée associe une clé `<module>.<destinataire>.<intention>` à :
 * - le composant React qui produit le rendu HTML/texte ;
 * - les `scenarios` (props pré-remplies pour la prévisualisation admin) ;
 * - les métadonnées affichées dans l'admin (`label`, `description`, `subject`, `preview`).
 */
export const emails = defineEmails({
  'auth.ccrt.ouverture-espace': {
    Component: OuvertureEspaceCcrt,
    description:
      "Envoyé automatiquement à la création d'un compte CCRT actif. Présente les demandes d'accompagnement du territoire et explique comment définir son mot de passe lors de la première connexion.",
    label: "Ouverture d'espace gestionnaire CCRT",
    preview: "Votre espace gestionnaire est prêt - Accédez aux demandes d'accompagnement de votre territoire",
    scenarios: ouvertureEspaceCcrtScenarios,
    subject: "[France Chaleur Urbaine] Ouverture d'espace gestionnaire",
    trigger: {
      description: "À la création par un admin d'un compte CCRT actif.",
      type: 'action',
    },
  },
  'auth.gestionnaire.ouverture-espace': {
    Component: OuvertureEspaceGestionnaire,
    description:
      "Envoyé manuellement par un admin via la page de gestion des utilisateurs, lorsqu'il crée un compte gestionnaire. Le destinataire doit ensuite cliquer sur « Mot de passe oublié » pour définir son mot de passe.",
    label: "Ouverture d'espace gestionnaire",
    preview: 'Votre espace gestionnaire est prêt - Accédez à vos demandes dès maintenant',
    scenarios: ouvertureEspaceScenarios,
    subject: '[France Chaleur Urbaine] Ouverture de votre espace gestionnaire',
    trigger: {
      description: "À la création d'un compte gestionnaire actif, par un admin ou via l'API partenaire.",
      type: 'action',
    },
  },
  'auth.utilisateur.confirmation-inscription': {
    Component: ConfirmationInscription,
    description:
      "Envoyé automatiquement à toute personne qui s'inscrit publiquement, contient un lien à cliquer pour confirmer son adresse email et activer son compte.",
    label: "Confirmation d'inscription",
    preview: 'Finalisez votre inscription en confirmant votre adresse email',
    scenarios: confirmationInscriptionScenarios,
    subject: '[France Chaleur Urbaine] Confirmez votre email',
    trigger: {
      description: "À l'inscription publique sur /inscription.",
      type: 'action',
    },
  },
  'auth.utilisateur.double-authentification-activee': {
    Component: DoubleAuthentificationActivee,
    description:
      "Envoyé à un admin quand une application d'authentification est enregistrée sur son compte, pour détecter un enregistrement qu'il n'aurait pas fait.",
    label: 'Double authentification activée',
    preview: "Une application d'authentification a été enregistrée sur votre compte",
    scenarios: doubleAuthentificationActiveeScenarios,
    subject: '[France Chaleur Urbaine] Double authentification activée sur votre compte',
    trigger: {
      description: "Au premier code valide saisi par l'admin sur la page de vérification (enregistrement de l'application).",
      type: 'action',
    },
  },
  'auth.utilisateur.double-authentification-reinitialisee': {
    Component: DoubleAuthentificationReinitialisee,
    description: "Envoyé à un admin dont la double authentification vient d'être réinitialisée par un autre admin.",
    label: 'Double authentification réinitialisée',
    preview: 'Votre double authentification a été réinitialisée par un administrateur',
    scenarios: doubleAuthentificationReinitialiseeScenarios,
    subject: '[France Chaleur Urbaine] Double authentification réinitialisée',
    trigger: {
      description: 'Quand un admin clique sur « Réinitialiser la double authentification » dans la gestion des utilisateurs.',
      type: 'action',
    },
  },
  'auth.utilisateur.reinitialisation-mot-de-passe': {
    Component: ReinitialisationMotDePasse,
    description: 'Envoyé à tout utilisateur ayant cliqué sur « Mot de passe oublié ». Lien valide 3 heures.',
    label: 'Réinitialisation du mot de passe',
    preview: 'Sécurisez votre compte en réinitialisant votre mot de passe',
    scenarios: reinitialisationMotDePasseScenarios,
    subject: '[France Chaleur Urbaine] Réinitialisation de votre mot de passe',
    trigger: {
      description: 'Au clic sur « Mot de passe oublié », uniquement si le compte existe et est actif.',
      type: 'action',
    },
  },
  'demands.ccrt.demandeur-non-contacte': {
    Component: DemandeurNonContacteCcrt,
    description: "Relance envoyée aux CCRT quand le demandeur d'une demande d'accompagnement répond « non » à la vérification du contact.",
    label: 'Demandeur non recontacté (CCRT)',
    preview: 'Un usager attend toujours votre prise de contact',
    scenarios: demandeurNonContacteCcrtScenarios,
    subject: '[France Chaleur Urbaine] Un usager indique ne pas avoir été recontacté',
    trigger: {
      description:
        "À la réponse « non » du demandeur depuis l'email de vérification du contact, une seule fois par demande. Destinataires : tous les comptes CCRT actifs ayant accès à la demande, quelles que soient leurs préférences de notification.",
      type: 'action',
    },
  },
  'demands.ccrt.nouvelle-demande-chaleur-renouvelable': {
    Component: NouvelleDemandeChaleurRenouvelable,
    description:
      "Envoyé chaque jour ouvré aux CCRT dont une permission territoriale couvre une demande d'accompagnement validée et pas encore notifiée (préférence « Nouvelles demandes » : quotidien) : un email détaillé par demande.",
    label: "Nouvelle demande d'accompagnement CCRT (quotidien)",
    preview: "Une nouvelle demande d'accompagnement est à traiter",
    scenarios: nouvelleDemandeChaleurRenouvelableScenarios,
    subject: "[France Chaleur Urbaine] À traiter : Nouvelle demande d'accompagnement",
    trigger: {
      description:
        "Cron du lundi au vendredi 10h10 — demandes d'accompagnement validées, sur un territoire du CCRT et non encore notifiées ; comptes ayant choisi la notification quotidienne.",
      type: 'cron',
    },
  },
  'demands.ccrt.nouvelles-demandes-a-traiter-weekly': {
    Component: NouvellesDemandesATraiterCcrtWeekly,
    description:
      "Récapitulatif hebdomadaire envoyé le lundi aux CCRT ayant choisi la notification hebdomadaire : toutes les nouvelles demandes d'accompagnement de la semaine écoulée sur leur territoire.",
    label: "Nouvelles demandes d'accompagnement CCRT (hebdomadaire)",
    preview: "Nouvelles demandes d'accompagnement cette semaine dans votre espace",
    scenarios: nouvellesDemandesATraiterCcrtWeeklyScenarios,
    subject: "[France Chaleur Urbaine] Nouvelle(s) demande(s) d'accompagnement cette semaine",
    trigger: {
      description:
        "Cron du lundi 10h10 — demandes d'accompagnement validées, sur un territoire du CCRT, non encore notifiées ou notifiées au cours des 7 derniers jours ; comptes ayant choisi la notification hebdomadaire.",
      type: 'cron',
    },
  },
  'demands.ccrt.rappel-demandes-en-attente': {
    Component: RappelDemandesEnAttenteCcrt,
    description:
      "Relance envoyée aux CCRT ayant au moins une demande d'accompagnement validée encore au statut « À traiter » dans le périmètre de leurs permissions territoriales.",
    label: 'Rappel demandes CCRT en attente',
    preview: "Des demandes d'accompagnement nécessitent votre attention",
    scenarios: rappelDemandesEnAttenteCcrtScenarios,
    subject: "[France Chaleur Urbaine] {{n}} demande(s) d'accompagnement en attente de traitement",
    trigger: {
      description: `Cron du mardi 9h50 — demandes d'accompagnement « À traiter » reçues depuis plus de ${businessRules.unhandledDemandReminderDays.display} (jour de la notification quotidienne, ou lundi du récapitulatif hebdomadaire) ; nécessite la préférence « Rappel des demandes en attente ».`,
      type: 'cron',
    },
  },
  'demands.ccrt.rappel-demandes-sans-evolution': {
    Component: DemandesSansEvolutionCcrt,
    description: `Relance trimestrielle envoyée aux CCRT ayant au moins une demande d'accompagnement en cours dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display} : nombre de demandes par statut, puis détail des plus anciennes.`,
    label: 'Demandes CCRT sans évolution (relance trimestrielle)',
    preview: "Des demandes d'accompagnement n'ont pas changé de statut depuis plusieurs mois",
    scenarios: demandesSansEvolutionCcrtScenarios,
    subject: `[France Chaleur Urbaine] {{n}} demande(s) d'accompagnement sans évolution depuis plus de ${businessRules.stuckDemandMonths.display}`,
    trigger: {
      description: `Cron du premier mardi de janvier, avril, juillet et octobre, 9h40 — demandes d'accompagnement validées, non archivées, en cours (ni « À traiter », ni closes), dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display}. Destinataires : tous les comptes CCRT actifs ayant accès à la demande, quelles que soient leurs préférences de notification.`,
      type: 'cron',
    },
  },
  'demands.demandeur.archivage-chaleur-renouvelable': {
    Component: ArchivageChaleurRenouvelable,
    description: 'Oriente le demandeur vers France Rénov’ après un archivage par l’équipe FCU.',
    label: 'Archivage d’une demande chaleur renouvelable',
    preview: 'Les prochaines étapes de votre demande d’accompagnement',
    scenarios: archivageChaleurRenouvelableScenarios,
    subject: '[France Chaleur Urbaine] Votre demande d’accompagnement : les prochaines étapes',
    trigger: { description: 'Archivage par un admin, sauf si l’envoi est décoché.', type: 'action' },
  },
  'demands.demandeur.confirmation-demande': {
    Component: ConfirmationDemande,
    description:
      "Accusé de réception envoyé au demandeur juste après dépôt. Contient une analyse d'éligibilité personnalisée (proche / intermédiaire / éloigné) selon la distance au réseau, le type de bâtiment et le département.",
    label: 'Confirmation de demande + éligibilité',
    preview: 'Votre demande de contact',
    scenarios: confirmationDemandeScenarios,
    subject: '[France Chaleur Urbaine] Votre demande de contact',
    trigger: {
      description: "Au dépôt d'une demande de raccordement (formulaire public ou espace connecté).",
      type: 'action',
    },
  },
  'demands.demandeur.confirmation-demande-chaleur-renouvelable': {
    Component: ConfirmationDemandeChaleurRenouvelable,
    description:
      "Accusé de réception envoyé au demandeur juste après dépôt d'une demande d'accompagnement chaleur renouvelable dédiée CCRT.",
    label: "Confirmation demande d'accompagnement chaleur renouvelable",
    preview: "Votre demande d'accompagnement a bien été envoyée",
    scenarios: confirmationDemandeChaleurRenouvelableScenarios,
    subject: "[France Chaleur Urbaine] Votre demande d'accompagnement",
    trigger: {
      description:
        "Au dépôt d'une demande d'accompagnement chaleur renouvelable dédiée CCRT ; les demandes classiques de raccordement gardent l'accusé de réception habituel.",
      type: 'action',
    },
  },
  'demands.demandeur.message-gestionnaire': {
    Component: MessageGestionnaire,
    description:
      'Email à contenu libre envoyé par un gestionnaire au demandeur via la plateforme FCU (le sujet et le corps sont rédigés par le gestionnaire).',
    label: 'Message libre du gestionnaire',
    preview: 'Message important concernant votre demande de raccordement',
    scenarios: messageGestionnaireScenarios,
    subject: '',
    trigger: {
      description: "À l'envoi manuel par un gestionnaire depuis sa liste de demandes.",
      type: 'action',
    },
  },
  'demands.demandeur.raccordement-non-realisable': {
    Component: RaccordementNonRealisable,
    description:
      'Email envoyé automatiquement au demandeur lorsque sa demande de raccordement est classée en « Non réalisable » depuis la plateforme (gestionnaire, collectivité ou admin), sauf avec le motif « Demande erronée ou doublon ». Pour une demande issue du parcours chaleur renouvelable, il reprend les solutions alternatives identifiées pendant la simulation.',
    label: 'Raccordement non réalisable',
    preview: 'Des solutions de chauffage adaptées existent pour votre bâtiment',
    scenarios: raccordementNonRealisableScenarios,
    subject: '[France Chaleur Urbaine] Votre demande de raccordement',
    trigger: {
      description:
        'Au changement manuel du statut d’une demande vers « Non réalisable » depuis la plateforme, une fois le motif confirmé (sauf « Demande erronée ou doublon »). Pas d’envoi pour un changement fait par l’API partenaire.',
      type: 'action',
    },
  },
  'demands.demandeur.suivi-demande': {
    Component: SuiviDemande,
    description:
      'Récapitulatif « Où en est votre demande ? » envoyé sur demande, sans compte, à toute adresse email associée à au moins une demande (raccordement ou accompagnement chaleur renouvelable). Une ligne par demande (adresse, libellé usager, explication), jamais le statut interne.',
    label: 'Suivi de demande (récapitulatif par email)',
    preview: 'Voici où en est votre demande sur France Chaleur Urbaine',
    scenarios: suiviDemandeScenarios,
    subject: '[France Chaleur Urbaine] Où en est votre demande ?',
    trigger: {
      description:
        "Saisie d'un email sur la page « Suivre ma demande » ou le bloc de la page d'accueil, si au moins une demande correspond à l'email et que le plafond horaire n'est pas atteint.",
      type: 'action',
    },
  },
  'demands.demandeur.transfert-chaleur-renouvelable': {
    Component: TransfertChaleurRenouvelable,
    description: 'Informe le demandeur du transfert vers le gestionnaire d’un réseau de chaleur.',
    label: 'Transfert d’une demande chaleur renouvelable',
    preview: 'Votre demande a été transmise au gestionnaire du réseau de chaleur',
    scenarios: transfertChaleurRenouvelableScenarios,
    subject: '[France Chaleur Urbaine] Votre demande a été transmise au gestionnaire du réseau de chaleur',
    trigger: { description: 'Transfert confirmé par un admin vers un réseau de chaleur.', type: 'action' },
  },
  'demands.demandeur.verification-contact': {
    Component: VerificationContact,
    description:
      "Vérification auprès du demandeur d'une demande de raccordement qu'il a bien été contacté par le gestionnaire du réseau, une fois la demande prise en charge. Deux boutons de réponse ; un « non » relance le gestionnaire.",
    label: 'Vérification du contact (raccordement)',
    preview: 'Votre gestionnaire de réseau vous a-t-il contacté ?',
    scenarios: verificationContactScenarios,
    subject: '[France Chaleur Urbaine] Avez-vous été recontacté(e) par le gestionnaire de réseau ?',
    trigger: {
      description: `Cron du lundi au vendredi 10h05 — ${businessRules.contactCheckDelayDays.display} après le premier passage de la demande au statut « Recontacté pour étude », une seule fois par demande. Pas d'envoi si la demande est revenue à « À traiter », est « Non réalisable », n'a pas de réseau affecté, a été déposée plus de ${businessRules.contactCheckMaxDemandAgeMonths.display} avant sa prise en charge, ou si le demandeur a déjà répondu.`,
      type: 'cron',
    },
  },
  'demands.demandeur.verification-contact-chaleur-renouvelable': {
    Component: VerificationContactChaleurRenouvelable,
    description:
      "Vérification auprès du demandeur d'une demande d'accompagnement chaleur renouvelable qu'il a bien été contacté par son conseiller (CCRT), une fois la demande prise en charge. Deux boutons de réponse ; un « non » relance les CCRT.",
    label: 'Vérification du contact (accompagnement)',
    preview: 'Votre conseiller chaleur renouvelable vous a-t-il contacté ?',
    scenarios: verificationContactChaleurRenouvelableScenarios,
    subject: '[France Chaleur Urbaine] Avez-vous été recontacté(e) par votre conseiller chaleur renouvelable ?',
    trigger: {
      description: `Cron du lundi au vendredi 10h05 — ${businessRules.contactCheckDelayDays.display} après le premier passage de la demande au statut « Recontacté pour premier échange », une seule fois par demande. Pas d'envoi si la demande est revenue à « À traiter », est « Non pertinent », est archivée, a été déposée plus de ${businessRules.contactCheckMaxDemandAgeMonths.display} avant sa prise en charge, ou si le demandeur a déjà répondu.`,
      type: 'cron',
    },
  },
  'demands.gestionnaire.demandeur-non-contacte': {
    Component: DemandeurNonContacte,
    description:
      "Relance envoyée aux gestionnaires quand le demandeur d'une demande de raccordement répond « non » à la vérification du contact.",
    label: 'Demandeur non contacté (gestionnaire)',
    preview: 'Un demandeur attend toujours votre prise de contact',
    scenarios: demandeurNonContacteScenarios,
    subject: '[France Chaleur Urbaine] Un demandeur indique ne pas avoir été contacté',
    trigger: {
      description:
        "À la réponse « non » du demandeur depuis l'email de vérification du contact, une seule fois par demande. Destinataires : tous les comptes actifs ayant une permission sur le réseau de la demande, quelles que soient leurs préférences de notification.",
      type: 'action',
    },
  },
  'demands.gestionnaire.etat-des-lieux-demandes-sans-evolution': {
    Component: DemandesSansEvolution,
    description: `État des lieux envoyé une seule fois aux gestionnaires, à la mise en place de la relance des demandes sans évolution : toutes leurs demandes de raccordement en cours dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display}, par statut, puis détail des plus anciennes.`,
    label: 'Demandes sans évolution (état des lieux)',
    preview: "État des lieux des demandes dont le statut n'a pas changé depuis plusieurs mois",
    scenarios: demandesSansEvolutionOverviewScenarios,
    subject: `[France Chaleur Urbaine] {{n}} demande(s) sans évolution depuis plus de ${businessRules.stuckDemandMonths.display}`,
    trigger: {
      description:
        "Lancement manuel par l'équipe technique, une seule fois (commande `pnpm cli demands:send-stuck-demands-overview`). Mêmes demandes et mêmes destinataires que la relance trimestrielle.",
      type: 'action',
    },
  },
  'demands.gestionnaire.nouvelles-demandes-a-traiter-daily': {
    Component: NouvellesDemandesATraiter,
    description:
      'Envoyé chaque jour ouvré aux gestionnaires de réseau ayant une ou plusieurs nouvelles demandes dans leur espace (préférence « Nouvelles demandes » : quotidien).',
    label: 'Nouvelles demandes à traiter (quotidien)',
    preview: 'Nouvelles demandes de raccordement à traiter dans votre espace',
    scenarios: nouvellesDemandesATraiterDailyScenarios,
    subject: '[France Chaleur Urbaine] Nouvelle(s) demande(s) dans votre espace gestionnaire',
    trigger: {
      description:
        'Cron du lundi au vendredi 10h — demandes validées, affectées à un réseau du gestionnaire et non encore notifiées ; comptes ayant choisi la notification quotidienne.',
      type: 'cron',
    },
  },
  'demands.gestionnaire.nouvelles-demandes-a-traiter-weekly': {
    Component: NouvellesDemandesATraiter,
    description:
      'Récapitulatif hebdomadaire envoyé le lundi aux gestionnaires de réseau ayant choisi la notification hebdomadaire : toutes les nouvelles demandes de la semaine écoulée, tous réseaux confondus.',
    label: 'Nouvelles demandes à traiter (hebdomadaire)',
    preview: 'Nouvelles demandes de raccordement cette semaine dans votre espace',
    scenarios: nouvellesDemandesATraiterWeeklyScenarios,
    subject: '[France Chaleur Urbaine] Nouvelle(s) demande(s) cette semaine dans votre espace gestionnaire',
    trigger: {
      description:
        'Cron du lundi 10h — demandes validées, affectées à un réseau du gestionnaire, non encore notifiées ou notifiées au cours des 7 derniers jours ; comptes ayant choisi la notification hebdomadaire.',
      type: 'cron',
    },
  },
  'demands.gestionnaire.rappel-demandes-en-attente': {
    Component: RappelDemandesEnAttente,
    description: 'Relance envoyée aux gestionnaires ayant des demandes encore au statut « À traiter ».',
    label: 'Rappel demandes en attente',
    preview: 'Action requise : Des demandes nécessitent votre attention',
    scenarios: rappelDemandesEnAttenteScenarios,
    subject: '[France Chaleur Urbaine] Vous avez des demandes en attente de prise en charge',
    trigger: {
      description: `Cron du mardi 9h55 — demandes « À traiter » reçues depuis plus de ${businessRules.unhandledDemandReminderDays.display} (jour de la notification quotidienne, ou lundi du récapitulatif hebdomadaire) ; nécessite la préférence « Rappel des demandes en attente ».`,
      type: 'cron',
    },
  },
  'demands.gestionnaire.rappel-demandes-sans-evolution': {
    Component: DemandesSansEvolution,
    description: `Relance trimestrielle envoyée aux gestionnaires ayant au moins une demande de raccordement en cours dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display} : nombre de demandes par statut, puis détail des plus anciennes.`,
    label: 'Demandes sans évolution (relance trimestrielle)',
    preview: "Des demandes n'ont pas changé de statut depuis plusieurs mois",
    scenarios: demandesSansEvolutionReminderScenarios,
    subject: `[France Chaleur Urbaine] {{n}} demande(s) sans évolution depuis plus de ${businessRules.stuckDemandMonths.display}`,
    trigger: {
      description: `Cron du premier mardi de janvier, avril, juillet et octobre, 9h45 — demandes validées, affectées à un réseau, en cours (ni « À traiter », ni closes), dont le statut n'a pas changé depuis plus de ${businessRules.stuckDemandMonths.display} ou dont la date est inconnue (antérieure à décembre 2025). Destinataires : tous les comptes actifs ayant une permission sur le réseau de la demande, quelles que soient leurs préférences de notification.`,
      type: 'cron',
    },
  },
  'reseaux.demandeur.accuse-reception': {
    Component: AccuseReceptionModificationReseau,
    description:
      "Accusé de réception envoyé au déposant juste après l'envoi d'un formulaire : texte « modification de fiche » ou texte « contribution à la cartographie » (tracé, périmètre, autre, avec la mention de l'attestation ADEME).",
    label: 'Accusé de réception de demande de modification de réseau',
    preview: 'Nous avons bien reçu votre demande',
    scenarios: accuseReceptionModificationReseauScenarios,
    subject: '[France Chaleur Urbaine] Nous avons bien reçu votre demande',
    trigger: {
      description: "Au dépôt d'une demande de modification de réseau depuis un formulaire public.",
      type: 'action',
    },
  },
  'reseaux.demandeur.demande-acceptee': {
    Component: DemandeModificationReseauAcceptee,
    description:
      "Mise en ligne des éléments transmis : sur la fiche du réseau (modification de fiche) ou sur la carte (tracé, périmètre). Envoyé au moment où l'admin applique la demande, jamais pour une demande close sans changement ni pour une demande « autre ».",
    label: 'Demande de modification de réseau mise en ligne',
    preview: 'Vos éléments ont été publiés',
    scenarios: demandeModificationReseauAccepteeScenarios,
    subject: '[France Chaleur Urbaine] Vos éléments ont été publiés',
    trigger: {
      description:
        'Au clic sur le bouton de mise en ligne (« Mettre à jour … et notifier », « Créer … et notifier ») par un admin, dans le détail d’une demande.',
      type: 'action',
    },
  },
});

type EmailTemplates = typeof emails;
export type EmailType = keyof EmailTemplates;

type TemplateProps<T extends EmailType> = React.ComponentProps<EmailTemplates[T]['Component']> & { preview?: string };

/**
 * Retourne la liste des modèles d'emails enregistrés avec leurs métadonnées,
 * destinée à l'admin (sidebar + panneau d'aperçu). Le HTML rendu n'est pas
 * inclus ici — il est récupéré à la demande via `renderEmailScenario`.
 */
export function listEmailTypes(): Array<{
  type: EmailType;
  label: string;
  description: string;
  subject: string;
  scenarios: Array<{ key: string; label: string }>;
  trigger: EmailTrigger;
}> {
  return ObjectKeys(emails).map((type) => ({
    description: emails[type].description,
    label: emails[type].label,
    scenarios: ObjectEntries(emails[type].scenarios).map(([key, { label }]) => ({ key, label })),
    subject: emails[type].subject,
    trigger: emails[type].trigger,
    type,
  }));
}

/**
 * Rend un email en HTML et texte plain à partir de ses props finales.
 * Utilisé en production par `sendEmailTemplate` pour générer le contenu
 * effectivement envoyé.
 */
export async function renderEmail<T extends EmailType>(type: T, templateParams: TemplateProps<T>) {
  const { preview, subject, Component } = emails[type];

  const email = <Component {...(templateParams as any)} preview={templateParams?.preview || preview} />;

  const [html, text] = await Promise.all([render(email), render(email, { plainText: true })]);

  return {
    html,
    subject,
    text,
  };
}

/**
 * Rend un email en réutilisant un scénario nommé enregistré dans la config.
 * Utilisé par l'admin pour prévisualiser un cas de figure pré-paramétré
 * (ex: les 22 variantes d'éligibilité de `confirmation-demande`).
 */
export async function renderEmailScenario<T extends EmailType>(type: T, scenarioKey: string) {
  const scenario = emails[type].scenarios[scenarioKey];
  if (!scenario) {
    throw new Error(`Unknown scenario "${scenarioKey}" for email "${type}"`);
  }
  return renderEmail(type, scenario.props as TemplateProps<T>);
}
