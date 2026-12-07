import { Button, Layout, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';

type DemandeurNonContacteCcrtProps = {
  address: string;
  demandUrl: string;
  /** Date the demand got its « Recontacté pour premier échange » status, already formatted. */
  handledDate: string;
  status: string;
};

/**
 * Tells the CCRT accounts with access to an accompaniment demand that its requester answered « no » to the contact check.
 */
const DemandeurNonContacteCcrt = ({ address, demandUrl, handledDate, status }: DemandeurNonContacteCcrtProps) => (
  <Layout>
    <Text>Bonjour,</Text>
    <Text>
      L'usager du <b>{address}</b> nous indique ne pas avoir été recontacté à ce jour, alors que sa demande d'accompagnement a été prise en
      charge le {handledDate} (statut actuel&nbsp;: «&nbsp;{status}&nbsp;»).
    </Text>
    <Text>
      Nous l'avions invité à vérifier ses courriers indésirables avant de répondre&nbsp;: il peut donc s'agir d'un message resté sans
      réponse, d'un numéro erroné ou d'un courrier jamais reçu. <b>Nous vous invitons à reprendre contact avec cette personne</b> depuis
      votre Espace CCRT, où vous retrouverez ses coordonnées, l'historique des échanges et les notes partagées sur la demande.
    </Text>
    <Button href={demandUrl} campaign="demands.ccrt.demandeur-non-contacte">
      Voir la demande
    </Button>
    <Text>Bien cordialement,</Text>
    <Text>L'équipe France Chaleur Urbaine</Text>
  </Layout>
);

export const scenarios = defineEmailScenarios<typeof DemandeurNonContacteCcrt>({
  defaut: {
    label: 'Usager non recontacté',
    props: {
      address: '15 rue Victor Renelle, 93240 Stains',
      demandUrl: '/pro/demandes-chaleur-renouvelable',
      handledDate: '12/05/2026',
      status: 'Recontacté pour premier échange',
    },
  },
});

export default DemandeurNonContacteCcrt;
