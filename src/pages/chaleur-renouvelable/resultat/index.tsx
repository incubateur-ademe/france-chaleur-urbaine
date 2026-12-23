import dynamic from 'next/dynamic';

import SimplePage from '@/components/shared/page/SimplePage';
import { useTrackPageView } from '@/modules/conversion-tracking/client/useTrackPageView';

const ChoixChauffageResults = dynamic(() => import('@/modules/chaleur-renouvelable/client/ChoixChauffageResults'), { ssr: false });

export default function ChaleurRenouvelableResultatPage() {
  useTrackPageView();
  return (
    <SimplePage
      title="Découvrez le chauffage qui vous convient&nbsp;!"
      currentPage="/chaleur-renouvelable"
      description="Découvrez les modes de chauffage renouvelables adaptés à votre logement"
      className="fr-py-6w bg-[#FFFCF9]"
    >
      <div className="fr-container">
        <ChoixChauffageResults />
      </div>
    </SimplePage>
  );
}
