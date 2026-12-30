export type DashboardLink = {
  label: string;
  subtitle: string;
  href: string;
  icon?: string;
  badge?: number | 'OK';
  section?: string;
};

export const professionalTools = {
  addresses: {
    href: '/pro/tests-adresses',
    icon: 'addresses',
    label: 'Tests d’adresses',
    subtitle: 'Tester une liste d’adresses en une fois',
  },
  costs: {
    href: '/pro/comparateur-couts-performances',
    icon: 'costs',
    label: 'Coûts et émissions CO2',
    subtitle: 'Comparez les coûts et émissions CO2 des solutions entre elles',
  },
  map: { href: '/carte', icon: 'map', label: 'Cartographie', subtitle: 'Visualisez les réseaux de chaleur autour de vous.' },
  networks: { href: '/reseaux', icon: 'networks', label: 'Liste des réseaux', subtitle: 'Caractéristiques de tous les réseaux de chaleur' },
  simulation: {
    href: '/chaleur-renouvelable',
    label: 'Simulateur de chauffage renouvelable',
    subtitle: 'Identifier les solutions adaptées à votre bâtiment',
  },
} satisfies Record<string, DashboardLink>;
export const tools = Object.values(professionalTools);

export const adminTools = [
  { href: '/admin/impostures', icon: 'impersonate', label: 'Impostures', subtitle: 'Endosser un rôle pour tester l’application' },
  { href: '/admin/iframes', icon: 'iframe', label: 'Générateur d’iframes', subtitle: 'Code d’intégration d’une carte' },
  { href: '/admin/emails', icon: 'email', label: 'Emails automatiques', subtitle: 'Prévisualiser les emails envoyés' },
  {
    href: '/admin/email-delivery',
    icon: 'delivery',
    label: 'Délivrabilité des emails',
    subtitle: 'Contacts bloqués côté Scaleway, historique, déblocage',
  },
  {
    href: '/admin/doc',
    icon: 'documentation',
    label: 'Documentations des workflows',
    subtitle: 'Gestionnaires, leurs réseaux et accès API',
  },
] satisfies DashboardLink[];

export const analytics = [
  { href: '/admin/events', label: 'Activité du site', subtitle: 'Activité des utilisateurs sur le site' },
  { href: '/admin/tests-adresses', label: 'Tests d’adresses', subtitle: 'Valider les demandes issues du simulateur' },
  {
    href: '/admin/reseaux/suivi',
    label: 'Suivi des réseaux',
    subtitle: 'Fiche, tracé ou périmètre, déposés par collectivités et exploitants',
  },
  { href: '/admin/conversion', label: 'Iframes de tests réseaux', section: 'Suivi du traffic', subtitle: 'Affichages → Tests → Demandes' },
  {
    href: '/admin/conversion/chaleur-renouvelable',
    label: 'Simulateur chaleur renouvelable',
    subtitle: 'Page d’arrivée → Contact proposé → Issue',
  },
  { href: '/admin/conversion/abus', label: 'Contrôle des abus', subtitle: 'Bannir les IP qui faussent les statistiques' },
] satisfies DashboardLink[];

export const personalProfile = {
  href: '/pro/mon-compte',
  label: 'Fiche membre',
  subtitle: 'Informations personnelles, périmètre et notification',
};
export const connectionRequests = { label: 'Demande de raccordement', subtitle: 'Affecter et suivre les demandes' };
export const networkChanges = {
  label: 'Modifications de réseau',
  subtitle: 'Fiche, tracé ou périmètre, déposés par collectivités et exploitants',
};
