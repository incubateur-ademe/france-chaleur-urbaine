import { Button, Layout, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';

type DemandeurNonContacteProps = {
  address: string;
  /** Date the demand got its « Recontacté pour étude » status, already formatted; null when the demand never got it. */
  handledDate: string | null;
  status: string;
};

/**
 * Tells the managers of a network that the requester of a connection demand answered « no » to the contact check.
 */
const DemandeurNonContacte = ({ address, handledDate, status }: DemandeurNonContacteProps) => (
  <Layout>
    <Text>Bonjour,</Text>
    <Text>
      Le demandeur du <b>{address}</b> nous indique ne pas avoir été contacté à ce jour
      {handledDate && (
        <>
          , alors que sa demande a été prise en charge le {handledDate} (statut actuel&nbsp;: «&nbsp;{status}&nbsp;»)
        </>
      )}
      .
    </Text>
    <Text>
      Nous l'avions invité à vérifier ses courriers indésirables avant de répondre&nbsp;: il peut donc s'agir d'un message resté sans
      réponse, d'un numéro erroné ou d'un courrier jamais reçu. <b>Nous vous invitons à reprendre contact avec cette personne</b> depuis
      votre Espace Gestionnaire, où vous retrouverez ses coordonnées et l'historique des échanges.
    </Text>
    <Button href="/pro/demandes" campaign="demands.gestionnaire.demandeur-non-contacte">
      Voir mes demandes
    </Button>
    <Text>Bien cordialement,</Text>
    <Text>L'équipe France Chaleur Urbaine</Text>
  </Layout>
);

export const scenarios = defineEmailScenarios<typeof DemandeurNonContacte>({
  defaut: {
    label: 'Demande prise en charge',
    props: { address: '15 rue Victor Renelle, 93240 Stains', handledDate: '12/05/2026', status: 'Recontacté pour étude' },
  },
  sansPriseEnCharge: {
    label: 'Demande jamais prise en charge (réponse à l’ancienne enquête)',
    props: { address: '15 rue Victor Renelle, 93240 Stains', handledDate: null, status: 'À traiter' },
  },
});

export default DemandeurNonContacte;
