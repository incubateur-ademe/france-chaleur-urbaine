import LegalNoticeComponent from '@incubateur-ademe/legal-pages-react/LegalNoticeWithBetaClient';

import { clientConfig } from '@/client-config';
import SimplePage from '@/components/shared/page/SimplePage';

function MentionsLegalesPage() {
  return (
    <SimplePage
      title="Mentions légales"
      description="Mentions légales de France Chaleur Urbaine, le service public de l'ADEME qui vous aide à trouver votre solution de chauffage écologique."
      layout="center"
    >
      <h1 className="fr-sr-only">Mentions légales</h1>
      <LegalNoticeComponent
        siteName="France Chaleur Urbaine"
        siteUrl={clientConfig.websiteUrl}
        licenceUrl="https://www.etalab.gouv.fr/licence-ouverte-open-licence/"
        date="23/12/2026"
        siteHost={{
          address: "8 rue de la Ville l'Évêque<br/>75008 Paris",
          country: 'France',
          email: 'privacy@scaleway.com',
          name: 'Scaleway',
        }}
        contactEmail={clientConfig.contactEmail}
      />
    </SimplePage>
  );
}

export default MentionsLegalesPage;
