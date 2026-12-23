import { businessRules } from '@/modules/app/business-rules';
import { Button, Layout, Link, Section, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { type StuckDemandsDigest, StuckDemandsTables } from '../demandes-sans-evolution';

type DemandesSansEvolutionProps = StuckDemandsDigest & {
  /** First send, launched by hand: introduces the reminder and announces the quarterly ones. */
  overview: boolean;
};

/**
 * Reminder sent to the managers about the connection demands whose status has not changed for months: the overview sent
 * once when the reminder starts, then the quarterly one.
 */
function DemandesSansEvolution({ overview, ...digest }: DemandesSansEvolutionProps) {
  const campaign = overview
    ? 'demands.gestionnaire.etat-des-lieux-demandes-sans-evolution'
    : 'demands.gestionnaire.rappel-demandes-sans-evolution';
  const stuckDelay = businessRules.stuckDemandMonths.display;

  return (
    <Layout>
      <Text>Bonjour,</Text>
      {overview && (
        <Text>
          France Chaleur Urbaine met en place une relance des demandes de raccordement dont le statut n'a pas évolué depuis longtemps. Voici
          l'état des lieux de votre <strong>espace Gestionnaire</strong> à ce jour.
        </Text>
      )}
      <Text style={{ fontWeight: 'bold' }}>
        {digest.demandCount} {digest.demandCount > 1 ? 'demandes' : 'demande'}
        {!overview && ' de votre espace Gestionnaire'} {digest.demandCount > 1 ? "n'ont" : "n'a"} pas changé de statut depuis plus de{' '}
        {stuckDelay}&nbsp;:
      </Text>

      <StuckDemandsTables {...digest} />

      <Text>
        <strong>Ces demandes ont évolué&nbsp;?</strong> 👉 rendez-vous sur votre{' '}
        <Link href="/pro/demandes" campaign={campaign} content="espace-gestionnaire">
          <strong>espace gestionnaire</strong>
        </Link>{' '}
        pour les mettre à jour&nbsp;!
      </Text>

      <Section style={{ padding: '8px 0 16px', textAlign: 'center' }}>
        <Button href="/pro/demandes" campaign={campaign}>
          Mettre à jour les demandes
        </Button>
      </Section>

      <Section style={{ padding: '0 0 16px' }}>
        <ul style={{ margin: '0 0 0 24px', padding: 0 }}>
          <li style={{ fontSize: '16px', lineHeight: '1.5', marginBottom: '8px' }}>
            <strong>Le projet avance&nbsp;:</strong> renseignez le statut correspondant (proposition commerciale envoyée, voté en AG,
            travaux en cours, réalisé).
          </li>
          <li style={{ fontSize: '16px', lineHeight: '1.5', marginBottom: '8px' }}>
            <strong>Le projet n'aboutira pas&nbsp;:</strong> passez la demande à «&nbsp;{DEMANDE_STATUS.UNREALISABLE}&nbsp;» ou «&nbsp;
            {DEMANDE_STATUS.ABANDONNED}&nbsp;», et informez le demandeur.
          </li>
        </ul>
      </Section>

      {overview ? (
        <Text>
          À partir du prochain trimestre, vous recevrez des relances pour les demandes dont le statut n'a pas été mis à jour depuis plus de{' '}
          {stuckDelay}.
        </Text>
      ) : (
        <Text>
          Une demande sort de cette relance dès que son statut change&nbsp;; sinon, elle réapparaîtra au prochain trimestre. Ces
          informations nous permettent d'évaluer l'impact du service à l'échelle nationale.
        </Text>
      )}

      <Text>Bien cordialement,</Text>
      <Text>L'équipe France Chaleur Urbaine</Text>
    </Layout>
  );
}

const previewDemands: StuckDemandsDigest['demands'] = [
  { address: '15 rue Victor Renelle, 93240 Stains', id: 'demand-1', lastChange: 'antérieur à 2026', status: DEMANDE_STATUS.RECONTACTED },
  { address: '8 avenue Jean Jaurès, 93240 Stains', id: 'demand-2', lastChange: '27/01/2026', status: DEMANDE_STATUS.RECONTACTED },
  { address: '3 rue des Lilas, 93240 Stains', id: 'demand-3', lastChange: '02/03/2026', status: DEMANDE_STATUS.VOTED },
];

export const overviewScenarios = defineEmailScenarios<typeof DemandesSansEvolution>({
  defaut: {
    label: 'État des lieux (plus de demandes que la liste)',
    props: {
      demandCount: 12,
      demands: previewDemands,
      overview: true,
      statuses: [
        { count: 9, oldestChange: 'antérieur à 2026', status: DEMANDE_STATUS.RECONTACTED },
        { count: 3, oldestChange: '02/03/2026', status: DEMANDE_STATUS.VOTED },
      ],
    },
  },
});

export const reminderScenarios = defineEmailScenarios<typeof DemandesSansEvolution>({
  defaut: {
    label: 'Relance trimestrielle',
    props: {
      demandCount: 3,
      demands: previewDemands,
      overview: false,
      statuses: [
        { count: 2, oldestChange: 'antérieur à 2026', status: DEMANDE_STATUS.RECONTACTED },
        { count: 1, oldestChange: '02/03/2026', status: DEMANDE_STATUS.VOTED },
      ],
    },
  },
  'une-demande': {
    label: 'Relance trimestrielle (une seule demande)',
    props: {
      demandCount: 1,
      demands: previewDemands.slice(1, 2),
      overview: false,
      statuses: [{ count: 1, oldestChange: '27/01/2026', status: DEMANDE_STATUS.RECONTACTED }],
    },
  },
});

export default DemandesSansEvolution;
