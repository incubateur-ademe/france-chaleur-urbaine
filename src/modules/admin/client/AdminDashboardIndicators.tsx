import { DashboardCards } from '@/components/dashboard/DashboardPanel';

import { adminDashboardIndicators, type AdminDashboardIndicators as Counts } from '../constants';

const queues = [
  { action: 'Valider les demandes', key: 'demandsToValidate' },
  { action: 'Traiter les modifications', key: 'networkChangeRequestsPending' },
  { action: 'Valider les demandes', key: 'renewableHeatDemandsToValidate' },
  { action: 'Réaffecter', key: 'pendingReassignments' },
] as const;

export default function AdminDashboardIndicators({ counts }: { counts?: Counts }) {
  const cards = queues.map(({ action, key }) => {
    const { href, label } = adminDashboardIndicators.find((indicator) => indicator.key === key)!;
    return { action, count: counts?.[key], href, label, warning: key === 'demandsToValidate' };
  });
  return <DashboardCards cards={cards} />;
}
