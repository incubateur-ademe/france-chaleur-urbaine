import DashboardAdmin from '@/components/dashboard/DashboardAdmin';
import { type DashboardCard, DashboardCards, DashboardPanel } from '@/components/dashboard/DashboardPanel';
import { connectionRequests, type DashboardLink, personalProfile, tools } from '@/components/dashboard/links';
import SimplePage from '@/components/shared/page/SimplePage';
import { useAuthentication } from '@/modules/auth/client/hooks';
import { canViewOwnDemands } from '@/modules/permissions/access';
import trpc from '@/modules/trpc/client';
import { withAuthentication } from '@/server/authentication';

function ProfessionalDashboard() {
  const { hasRole, user } = useAuthentication();
  const personal = hasRole('professionnel');
  const ccrt = hasRole('ccrt');
  const { data } = trpc.demands.dashboard.useQuery(undefined, { refetchInterval: 60_000, staleTime: 0 });
  const cards: DashboardCard[] = [];
  const links: DashboardLink[] = [];
  if (personal && user && canViewOwnDemands(user)) {
    cards.push({
      action: 'Consulter les demandes',
      count: data?.own,
      href: '/pro/mes-demandes',
      label: 'Demandes de raccordement en cours',
      warning: true,
    });
    links.push({ badge: data?.own, href: '/pro/mes-demandes', label: connectionRequests.label, subtitle: 'Suivre les demandes' });
  } else if (!personal && !ccrt) {
    const queue = data?.groups;
    cards.push(
      {
        action: 'Consulter les demandes',
        count: queue?.['a-traiter'],
        href: '/pro/demandes?vue=a-traiter',
        label: 'Demandes de raccordement à traiter',
        warning: true,
      },
      { action: 'Suivre les demandes', count: queue?.['en-cours'], href: '/pro/demandes?vue=en-cours', label: 'En cours' },
      { action: 'Voir les demandes', count: queue?.cloturees, href: '/pro/demandes?vue=cloturees', label: 'Clôturées' },
      { action: 'Historique complet', count: queue?.all, href: '/pro/demandes?vue=all', label: 'Toutes les demandes', warning: true }
    );
    links.push(
      { ...connectionRequests, badge: queue?.['a-traiter'], href: '/pro/demandes' },
      {
        href: '/pro/mon-compte?onglet=perimetre',
        label: data?.canManageNetworks ? 'Modifications de réseau' : 'Mon périmètre',
        subtitle: data?.canManageNetworks
          ? 'Fiche, tracé ou périmètre des réseaux de chaleur et de froid'
          : 'Consulter mes réseaux et territoires',
      }
    );
  }
  if (ccrt || data?.renewable !== undefined) {
    const href = '/pro/demandes-chaleur-renouvelable';
    cards.push({ action: 'Consulter les demandes', count: data?.renewable, href, label: 'Demandes chaleur renouvelable' });
    links.push({
      badge: data?.renewable,
      href,
      label: 'Demande chaleur renouvelable',
      subtitle: 'Suivre les demandes issues du simulateur',
    });
  }
  return (
    <>
      {cards.length > 0 && <DashboardCards title={personal ? 'En cours' : 'À traiter'} cards={cards} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <DashboardPanel title="Gestion" links={[...links, personalProfile]} />
        <DashboardPanel title="Outils" links={tools} />
      </div>
    </>
  );
}

export default function DashboardPage() {
  const { hasRole } = useAuthentication();
  return (
    <SimplePage
      title="Tableau de bord"
      mode="authenticated"
      className="flex flex-col gap-6 w-full max-w-[80.5rem] mx-auto mt-12 mb-16 px-4 sm:px-6 bg-(--background-default-grey)"
    >
      <h1 className="text-[32px] leading-10 mb-0">Tableau de bord</h1>
      {hasRole('admin') ? <DashboardAdmin /> : <ProfessionalDashboard />}
    </SimplePage>
  );
}
export const getServerSideProps = withAuthentication();
