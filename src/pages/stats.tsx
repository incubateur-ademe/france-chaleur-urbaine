import Statistics from '@/components/Statistics/Statistics';
import SimplePage from '@/components/shared/page/SimplePage';

function Statistiques() {
  return (
    <SimplePage
      title="Statistiques de France Chaleur Urbaine"
      description="Découvrez l'impact de France Chaleur Urbaine, un service de l'ADEME (demandes de raccordement, tests d'adresse, visites…)."
    >
      <Statistics />
    </SimplePage>
  );
}

export default Statistiques;
