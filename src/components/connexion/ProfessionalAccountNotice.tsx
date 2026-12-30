import Link from '@/components/ui/Link';
import { DEMAND_TRACKING_PAGE_PATH } from '@/modules/demand-tracking/constants';

/**
 * Introduces the professional workspace and keeps public demand tracking accessible.
 */
export function ProfessionalAccountNotice() {
  return (
    <aside className="border border-(--border-default-grey) bg-(--background-alt-blue-cumulus) p-4 sm:p-6 text-lg">
      <h2 className="text-lg mb-2.5">Nouveau sur l’espace professionnel&nbsp;?</h2>
      <ul className="list-disc pl-7 mb-2.5 [&_li]:pb-0">
        <li>Gérer les demandes de raccordement aux réseaux de chaleur</li>
        <li>Gérer les demandes de chaleur renouvelable</li>
        <li>Mettre à jour les informations de vos réseaux</li>
        <li>Utiliser les outils professionnels&nbsp;: tests d’adresses en masse, comparateur, simulateur…</li>
      </ul>
      <Link className="text-(--text-action-high-blue-france)" href="/espace-pro">
        Découvrir l’espace professionnel
      </Link>
      <div className="mt-6 text-sm">
        <Link href={DEMAND_TRACKING_PAGE_PATH}>Suivre ma demande sans compte</Link>
      </div>
    </aside>
  );
}
