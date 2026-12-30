import AdminDashboardIndicators from '@/modules/admin/client/AdminDashboardIndicators';
import { DataDiagnosticIssues, useDataDiagnostic } from '@/modules/data-diagnostic/client/DataDiagnosticIssues';
import trpc from '@/modules/trpc/client';

import { DashboardPanel } from './DashboardPanel';
import { adminTools, analytics, connectionRequests, networkChanges } from './links';

export default function DashboardAdmin() {
  const { data: counts } = trpc.admin.getDashboardIndicators.useQuery(undefined, { refetchInterval: 60_000, staleTime: 0 });
  const { data: access } = trpc.demands.dashboard.useQuery(undefined, { refetchInterval: 60_000, staleTime: 0 });
  const diagnostic = useDataDiagnostic();
  const issues = diagnostic.data?.reduce((total, issue) => total + issue.totalCount, 0);
  return (
    <>
      <AdminDashboardIndicators counts={counts} />
      <div className="grid gap-6 lg:grid-cols-2">
        <DashboardPanel
          title="Gestion"
          links={[
            { ...connectionRequests, badge: counts?.demandsToValidate, href: '/admin/demandes' },
            {
              badge: counts?.renewableHeatDemandsToValidate,
              href: '/admin/demandes-chaleur-renouvelable',
              label: 'Demande chaleur renouvelable',
              subtitle: 'Valider les demandes issues du simulateur',
            },
            { ...networkChanges, badge: counts?.networkChangeRequestsPending, href: '/admin/modifications-reseau' },
            { href: '/admin/reseaux', label: 'Réseaux', subtitle: 'Réseaux de chaleur et de froid' },
            {
              badge: counts?.organizationNetworksDrift || undefined,
              href: '/admin/organizations',
              label: 'Organisations',
              subtitle: 'Gestionnaires, leurs réseaux et accès API',
            },
            {
              badge: access?.requests || undefined,
              href: access?.requests ? '/admin/users?onglet=acces' : '/admin/users',
              label: 'Utilisateur',
              subtitle: 'Comptes et rôles de l’application',
            },
            {
              href: '/admin/territoires',
              label: 'Territoires personnalisés',
              subtitle: 'Périmètres sur mesure attribuables comme permission',
            },
          ]}
        />
        <DashboardPanel title="Pilotage" links={analytics} />
        <DashboardPanel title="Outils" links={adminTools} />
        <DashboardPanel
          title="Système"
          links={[
            {
              badge: counts?.jobsInError === 0 ? 'OK' : counts?.jobsInError,
              href: '/admin/jobs',
              label: 'Suivi des tâches',
              subtitle: 'Tâches asynchrones et crons',
            },
            { href: '/admin/diagnostic', label: 'Diagnostic système', subtitle: 'Etat des outils et configurations' },
            {
              badge: diagnostic.isError ? undefined : issues === 0 ? 'OK' : issues,
              href: '#diagnostic-donnees',
              label: 'Diagnostic des données',
              subtitle: 'Incohérences utilisateurs, permissions, demandes',
            },
            {
              href: '/admin/retention',
              label: 'Conservation des données',
              subtitle: 'Durée de conservation : comptes inactifs, demandes closes',
            },
            {
              href: '/admin/doc/inscription-comptes#anciens-comptes-particuliers',
              label: 'Suppression des comptes particuliers',
              subtitle: 'Annonce de suppression aux titulaires',
            },
          ]}
        />
      </div>
      <div id="diagnostic-donnees" className="scroll-mt-(--header-height)">
        <DataDiagnosticIssues diagnostic={diagnostic} />
      </div>
    </>
  );
}
