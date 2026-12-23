export type EmailTriggerType = 'action' | 'cron';

/** Structured description of what causes an email to be sent, displayed in the admin (emails page + workflow doc). */
export type EmailTrigger = {
  type: EmailTriggerType;
  /** French description of the exact trigger condition, including who performs the action */
  description: string;
};

export const emailTriggerTypeLabels: Record<EmailTriggerType, string> = {
  action: 'Action manuelle',
  cron: 'Automatique (cron)',
};

export const emailTriggerTypeBadgeClasses: Record<EmailTriggerType, string> = {
  action: 'fr-badge--blue-ecume',
  cron: 'fr-badge--purple-glycine',
};

/** Scaleway TEM reason codes and historical Brevo codes kept for existing audit events. */
const emailBlockReasonLabels: Record<string, string> = {
  adminBlocked: 'Bloqué manuellement dans Brevo',
  contactFlaggedAsSpam: 'Signalé comme spam par le destinataire',
  hardBounce: 'Rejet définitif par le serveur destinataire (hard bounce)',
  mailbox_full: 'Boîte du destinataire pleine',
  mailbox_not_found: 'Adresse du destinataire inexistante',
  manual: 'Bloqué manuellement dans Scaleway TEM',
  spam: 'Email identifié comme indésirable',
  unknown_type: 'Blocage automatique Scaleway TEM',
  unsubscribedViaApi: "Désinscription via l'API Brevo",
  unsubscribedViaEmail: 'Désinscription depuis un email (lien « se désabonner »)',
  unsubscribedViaMA: 'Désinscription via une automation marketing Brevo',
};

export const getEmailBlockReasonLabel = (code: string) => emailBlockReasonLabels[code] ?? code;

type EmailEventSeverity = 'success' | 'warning' | 'error' | 'info';

/** Scaleway TEM delivery statuses and historical Brevo event labels. */
const emailEventLabels: Record<string, { label: string; severity: EmailEventSeverity }> = {
  blocked: { label: 'Bloqué (non envoyé)', severity: 'error' },
  canceled: { label: 'Envoi annulé', severity: 'warning' },
  clicks: { label: 'Clic', severity: 'info' },
  deferred: { label: 'Différé', severity: 'warning' },
  delivered: { label: 'Délivré', severity: 'success' },
  error: { label: 'Erreur', severity: 'error' },
  failed: { label: 'Échec de l’envoi', severity: 'error' },
  hardBounces: { label: 'Rejet définitif (hard bounce)', severity: 'error' },
  invalid: { label: 'Adresse invalide', severity: 'error' },
  loadedByProxy: { label: 'Ouvert (via proxy)', severity: 'info' },
  new: { label: 'Envoi demandé', severity: 'info' },
  opened: { label: 'Ouvert', severity: 'info' },
  requests: { label: 'Envoi demandé', severity: 'info' },
  sending: { label: 'Envoi en cours', severity: 'info' },
  sent: { label: 'Envoyé', severity: 'success' },
  softBounces: { label: 'Rejet temporaire (soft bounce)', severity: 'warning' },
  spam: { label: 'Signalé comme spam', severity: 'error' },
  unknown: { label: 'Statut inconnu', severity: 'info' },
  unsubscribed: { label: 'Désinscription', severity: 'error' },
};

export const getEmailEventLabel = (event: string) => emailEventLabels[event] ?? { label: event, severity: 'info' as const };

const emailUnblockSources = ['admin', 'external'] as const;
export type EmailUnblockSource = (typeof emailUnblockSources)[number];

export const emailUnblockSourceLabels: Record<EmailUnblockSource, string> = {
  admin: 'par un admin',
  external: 'détecté à la synchronisation (déblocage fait hors FCU)',
};

/**
 * What a sent email is about: each option of `sendEmailTemplate` naming it, with the context of the `email_sent` audit event
 * it stands for. Adding a kind of traced object is adding a line here.
 */
export const emailTraceContexts = {
  ccrtDemandId: 'ccrt_demand',
  demandId: 'demand',
  networkChangeRequestId: 'network_change_request',
  savedResultId: 'saved_result',
  userId: 'user',
} as const;
export type EmailTraceKey = keyof typeof emailTraceContexts;
export type EmailTraceContextType = (typeof emailTraceContexts)[EmailTraceKey];
