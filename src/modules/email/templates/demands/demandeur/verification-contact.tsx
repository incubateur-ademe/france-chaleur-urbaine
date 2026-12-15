import { getContactCheckUrl } from '@/modules/demand-contact-check/constants';
import { Button, Layout, Section, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';

const campaign = 'demands.demandeur.verification-contact';

type VerificationContactProps = {
  firstName: string;
  /** Deposit date of the demand, already formatted. */
  date: string;
  address: string;
  /** Network manager as displayed on the network page, null when unknown. */
  managerName: string | null;
  networkName: string | null;
  token: string;
};

/**
 * Asks the requester of a connection demand, 60 days after the manager took it in charge, whether the manager did contact them.
 */
const VerificationContact = ({ firstName, date, address, managerName, networkName, token }: VerificationContactProps) => {
  const manager = managerName ?? 'le gestionnaire du réseau';
  const toManager = managerName ? `à ${managerName}` : 'au gestionnaire du réseau';
  return (
    <Layout>
      <Text>Bonjour {firstName},</Text>
      <Text>
        Le {date}, vous avez utilisé France Chaleur Urbaine pour être mis en relation avec le gestionnaire du réseau de chaleur le plus
        proche du <b>{address}</b>. Votre demande a été transmise <b>{toManager}</b>
        {networkName ? (
          <>
            {' '}
            (réseau&nbsp;: <b>{networkName}</b>)
          </>
        ) : null}
        .
      </Text>
      <Text>
        France Chaleur Urbaine met en relation, mais n'intervient pas dans le raccordement lui-même&nbsp;:{' '}
        <b>c'est {toManager} de vous contacter</b> et d'étudier votre projet. Ce gestionnaire nous a indiqué avoir pris votre demande en
        charge, et nous souhaitons nous assurer que le contact a bien eu lieu de votre côté.
      </Text>
      <Text>
        <b>Avant de répondre, pensez à vérifier vos courriers indésirables (spams)</b>&nbsp;: les messages des gestionnaires de réseau y
        arrivent parfois.
      </Text>
      <Text>Avez-vous été contacté(e) au moins une fois par {manager}&nbsp;?</Text>
      <Section style={{ alignItems: 'center', display: 'flex', justifyContent: 'center', padding: '8px 0' }}>
        <Button href={getContactCheckUrl(token, true)} campaign={campaign} content="contact-oui" style={{ marginRight: '8px' }}>
          👍 Oui, j'ai été contacté(e)
        </Button>
        <Button href={getContactCheckUrl(token, false)} campaign={campaign} content="contact-non">
          👎 Non, pas encore
        </Button>
      </Section>
      <Text>
        Si vous répondez «&nbsp;non&nbsp;», nous relançons directement {manager}. Votre réponse nous permet aussi d'évaluer la qualité du
        service rendu.
      </Text>
      <Text>Bien cordialement,</Text>
      <Text>L'équipe France Chaleur Urbaine</Text>
    </Layout>
  );
};

const sampleProps = {
  address: '15 rue Victor Renelle, 93240 Stains',
  date: '12/05/2026',
  firstName: 'Alain',
  token: '00000000-0000-4000-8000-000000000000',
};

export const scenarios = defineEmailScenarios<typeof VerificationContact>({
  defaut: {
    label: 'Gestionnaire et réseau connus',
    props: { ...sampleProps, managerName: 'ENGIE Solutions', networkName: 'Réseau de Stains' },
  },
  sansGestionnaire: {
    label: 'Gestionnaire non renseigné sur la fiche du réseau',
    props: { ...sampleProps, managerName: null, networkName: 'Réseau de Stains' },
  },
});

export default VerificationContact;
