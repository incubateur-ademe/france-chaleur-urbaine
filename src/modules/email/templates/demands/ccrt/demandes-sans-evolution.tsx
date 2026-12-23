import { businessRules } from '@/modules/app/business-rules';
import { Button, Layout, Link, Section, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';

import { type StuckDemandsDigest, StuckDemandsTables } from '../demandes-sans-evolution';

const EMAIL_CAMPAIGN = 'demands.ccrt.rappel-demandes-sans-evolution';

type DemandesSansEvolutionProps = StuckDemandsDigest & {
  demandListUrl: string;
};

/**
 * Quarterly reminder sent to the CCRT about the accompaniment demands whose status has not changed for months.
 */
function DemandesSansEvolution({ demandListUrl, ...digest }: DemandesSansEvolutionProps) {
  return (
    <Layout>
      <Text>Bonjour,</Text>
      <Text style={{ fontWeight: 'bold' }}>
        {digest.demandCount} {digest.demandCount > 1 ? 'demandes' : 'demande'} de votre espace CCRT{' '}
        {digest.demandCount > 1 ? "n'ont" : "n'a"} pas changé de statut depuis plus de {businessRules.stuckDemandMonths.display}&nbsp;:
      </Text>

      <StuckDemandsTables {...digest} />

      <Text>
        <strong>Ces demandes ont évolué&nbsp;?</strong> 👉 rendez-vous sur votre{' '}
        <Link href={demandListUrl} campaign={EMAIL_CAMPAIGN} content="espace-ccrt">
          <strong>espace CCRT</strong>
        </Link>{' '}
        pour les mettre à jour&nbsp;!
      </Text>

      <Section style={{ padding: '8px 0 16px', textAlign: 'center' }}>
        <Button href={demandListUrl} campaign={EMAIL_CAMPAIGN}>
          Mettre à jour les demandes
        </Button>
      </Section>

      <Section style={{ padding: '0 0 16px' }}>
        <ul style={{ margin: '0 0 0 24px', padding: 0 }}>
          <li style={{ fontSize: '16px', lineHeight: '1.5', marginBottom: '8px' }}>
            <strong>L'accompagnement avance&nbsp;:</strong> renseignez le statut correspondant et, le cas échéant, l'état du projet.
          </li>
          <li style={{ fontSize: '16px', lineHeight: '1.5', marginBottom: '8px' }}>
            <strong>La demande ne relève pas de votre accompagnement&nbsp;:</strong> passez-la à «&nbsp;Non pertinent&nbsp;» ou
            «&nbsp;Réorienté vers France Rénov’&nbsp;», et informez le demandeur.
          </li>
          <li style={{ fontSize: '16px', lineHeight: '1.5', marginBottom: '8px' }}>
            <strong>Le projet est abandonné ou abouti&nbsp;:</strong> passez la demande à «&nbsp;Projet abandonné par le prospect&nbsp;» ou
            «&nbsp;Installation réalisée&nbsp;».
          </li>
        </ul>
      </Section>

      <Text>
        Une demande sort de cette relance dès que son statut change&nbsp;; sinon, elle réapparaîtra au prochain trimestre. Ces informations
        nous permettent d'évaluer l'impact du dispositif à l'échelle nationale.
      </Text>

      <Text>Bien cordialement,</Text>
      <Text>L'équipe France Chaleur Urbaine</Text>
    </Layout>
  );
}

export const scenarios = defineEmailScenarios<typeof DemandesSansEvolution>({
  defaut: {
    label: 'Relance trimestrielle',
    props: {
      demandCount: 2,
      demandListUrl: '/pro/demandes-chaleur-renouvelable',
      demands: [
        {
          address: '15 rue Victor Renelle, 93240 Stains',
          housingType: 'immeuble_chauffage_collectif',
          id: 'demand-1',
          lastChange: '12/05/2026',
          status: 'Recontacté pour premier échange',
        },
        {
          address: '3 rue des Lilas, 93240 Stains',
          housingType: 'immeuble_chauffage_collectif',
          id: 'demand-2',
          lastChange: '20/05/2026',
          status: 'Etude d’opportunité en cours',
        },
      ],
      statuses: [
        { count: 1, oldestChange: '12/05/2026', status: 'Recontacté pour premier échange' },
        { count: 1, oldestChange: '20/05/2026', status: 'Etude d’opportunité en cours' },
      ],
    },
  },
});

export default DemandesSansEvolution;
