import { typeLogementOptions } from '@/modules/chaleur-renouvelable/constants';
import { Button, Layout, Link, Note, SummaryTable, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';
import type { SavedResultSnapshot } from '@/modules/saved-results/constants';
import { getRenewableResultPath, getSavedResultPath } from '@/modules/saved-results/links';

type ResultEmailProps = {
  result: SavedResultSnapshot;
  cancellationToken: string;
  savedAt: string;
  reminder?: boolean;
  isCcrtCovered?: boolean;
};

/** Result recap and the unique reminder share their result links and cancellation notice. */
export default function ResultEmail({ result, cancellationToken, savedAt, reminder = false, isCcrtCovered = false }: ResultEmailProps) {
  const campaign = reminder ? 'resultats.demandeur.rappel-resultat' : 'resultats.demandeur.envoi-resultat';
  const isNetwork = result.kind === 'heat-network';
  const isFar = result.distanceCategory === 'far';
  const resultPath = getSavedResultPath(result);
  return (
    <Layout>
      <Text>Bonjour,</Text>
      <Text>
        {reminder ? 'Il y a 3 mois, vous avez testé l’adresse' : 'Voici le résultat de votre test sur France Chaleur Urbaine pour le'}{' '}
        <strong>{result.address}</strong>
        {!reminder && <> ({typeLogementOptions.find((option) => option.value === result.buildingType)?.label})</>}.
      </Text>
      {!reminder && isNetwork && !result.cityNetwork && (
        <>
          <SummaryTable
            rows={[
              [
                'Potentiel de raccordement',
                result.network?.futurNetwork && result.network.isEligible
                  ? 'Réseau en projet à proximité'
                  : result.distanceCategory === 'close'
                    ? 'Favorable : réseau à proximité immédiate'
                    : result.distanceCategory === 'intermediate'
                      ? 'Envisageable : réseau assez proche'
                      : 'Pas de réseau à proximité pour le moment',
              ],
              ['Réseau le plus proche', result.network?.name],
              ['Distance à vol d’oiseau', result.network?.distance == null ? null : `${result.network.distance} m`],
              ['Gestionnaire', result.network?.gestionnaire],
            ]}
          />
          {result.network?.inPDP && (
            <Text>
              Votre adresse est dans le périmètre de développement prioritaire du réseau&nbsp;: une obligation de raccordement peut exister.{' '}
              <Link href="/ressources/obligations-raccordement" campaign={campaign} content="obligation">
                En savoir plus
              </Link>
            </Text>
          )}
        </>
      )}
      {!reminder && isNetwork && result.cityNetwork && (
        <Text>
          {result.cityNetwork.cityHasNetwork
            ? 'Un réseau de chaleur passe dans cette ville. Renseignez une adresse précise pour connaître le potentiel de raccordement de votre bâtiment.'
            : result.cityNetwork.cityHasFuturNetwork
              ? 'Un réseau de chaleur est en projet dans cette ville. Renseignez une adresse précise pour connaître le potentiel de raccordement de votre bâtiment.'
              : 'Il n’y a pour le moment pas de réseau de chaleur dans cette ville.'}
        </Text>
      )}
      {!isNetwork && (
        <Text>
          Les solutions les plus compatibles identifiées par le simulateur&nbsp;:{' '}
          {result.solutions.length ? result.solutions.join(', ') : 'aucune solution identifiée avec les paramètres saisis'}.
        </Text>
      )}
      {!reminder && (
        <Button href={resultPath} campaign={campaign} content="revoir-resultat">
          {isNetwork ? 'Revoir mon résultat' : 'Voir ma simulation'}
        </Button>
      )}
      {isNetwork && (!result.cityNetwork || reminder) && (
        <>
          <Text>
            {isFar
              ? result.cityNetwork
                ? 'Une adresse précise est nécessaire pour connaître le potentiel de raccordement de votre bâtiment. D’autres solutions de chauffage renouvelable peuvent aussi être étudiées.'
                : 'Il n’existe pas de réseau de chaleur à proximité de votre bâtiment à ce jour. Il existe cependant d’autres solutions pour bénéficier d’un mode de chauffage plus performant et plus écologique. En moins d’une minute, notre simulateur identifie les solutions les plus adaptées à votre bâtiment et à son environnement.'
              : result.distanceCategory === 'close'
                ? `Votre bâtiment est situé à proximité d’un réseau de chaleur (moins de ${result.closeDistance} m). Si votre immeuble est chauffé collectivement, il s’agit du cas le plus favorable pour un raccordement.`
                : 'Votre bâtiment n’est pas à proximité immédiate d’un réseau de chaleur, mais il reste suffisamment proche pour qu’un raccordement soit envisageable.'}
          </Text>
          {!isFar && (
            <Text>
              La prochaine étape est de demander une étude du potentiel de raccordement, gratuite et sans engagement. Le gestionnaire du
              réseau le plus proche vous recontactera pour confirmer la faisabilité technique et vous fournir une première estimation
              financière, de quoi présenter un projet concret à votre syndic ou en assemblée générale.
            </Text>
          )}
          <Button
            href={isFar ? getRenewableResultPath(result) : resultPath}
            campaign={campaign}
            content={isFar ? 'decouvrir-solutions' : 'demander-etude'}
          >
            {isFar ? 'Découvrir les solutions adaptées à mon bâtiment' : 'Demander une étude du potentiel de raccordement'}
          </Button>
          {reminder && !isFar && (
            <Text>
              Pour préparer votre projet, vous pouvez aussi{' '}
              <Link href="/documentation/guide-france-chaleur-urbaine.pdf" campaign={campaign} content="guide">
                télécharger notre guide
              </Link>
              , qui récapitule les grandes étapes pour se raccorder à un réseau de chaleur et les principales aides financières disponibles.
            </Text>
          )}
        </>
      )}
      {!isNetwork && reminder && (
        <>
          <Text>
            {isCcrtCovered
              ? 'La prochaine étape est d’échanger avec le conseiller chaleur renouvelable de votre territoire. Ce conseiller du service public, neutre et gratuit, fait le point sur votre projet et vous accompagne dans les prochaines étapes.'
              : 'Pour avancer, échangez avec un·e conseiller·ère France Rénov’, qui vous accompagnera gratuitement dans votre projet.'}
          </Text>
          <Button
            href={isCcrtCovered ? `${resultPath}#help-ademe` : 'https://france-renov.gouv.fr/preparer-projet/trouver-conseiller'}
            campaign={campaign}
            content={isCcrtCovered ? 'demander-accompagnement' : 'france-renov'}
          >
            {isCcrtCovered ? 'Demander un accompagnement' : 'Trouver mon conseiller France Rénov’'}
          </Button>
          {isCcrtCovered && (
            <Text>
              Pour préparer l’échange, vous pouvez réunir les factures ou relevés de consommation d’énergie, le dernier procès-verbal
              d’assemblée générale et, si vous en avez un, votre audit énergétique.
            </Text>
          )}
        </>
      )}
      {reminder && (
        <Text>
          Vous avez déjà fait une demande avec une autre adresse email, ou votre projet n’est plus d’actualité&nbsp;? Vous pouvez ignorer ce
          message&nbsp;: c’est le seul rappel que vous recevrez.
        </Text>
      )}
      <Text>
        Une question&nbsp;? Vous pouvez contacter l’équipe France Chaleur Urbaine via le{' '}
        <Link href="/contact" campaign={campaign} content="contact">
          formulaire de contact
        </Link>
        .
      </Text>
      <Text>
        Bien cordialement,
        <br />
        L’équipe France Chaleur Urbaine
      </Text>
      <Note>
        Vous recevez cet email car votre adresse a été saisie pour recevoir un résultat sur France Chaleur Urbaine le{' '}
        {new Date(savedAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}. Si vous n’êtes pas à l’origine de cette demande, vous
        pouvez ignorer ce message. <Link href={`/annuler-rappel-resultat?token=${cancellationToken}`}>Annuler ce rappel</Link>.
      </Note>
    </Layout>
  );
}

const networkResult: SavedResultSnapshot = {
  address: '10 rue de Rivoli, 75001 Paris',
  buildingType: 'immeuble_chauffage_collectif',
  cityCode: '75101',
  closeDistance: 60,
  distanceCategory: 'close',
  kind: 'heat-network',
  latitude: 48.8566,
  longitude: 2.3522,
  network: {
    co2: null,
    distance: 25,
    futurNetwork: false,
    gestionnaire: 'CPCU',
    hasNoTraceNetwork: false,
    hasPDP: true,
    id: '7501C',
    inPDP: true,
    isClasse: true,
    isEligible: true,
    name: 'Réseau de Paris',
    tauxENRR: 50,
    veryEligibleDistance: 60,
  },
};
const renewableResult: SavedResultSnapshot = {
  address: networkResult.address,
  buildingType: networkResult.buildingType,
  cityCode: networkResult.cityCode,
  kind: 'renewable',
  latitude: networkResult.latitude,
  longitude: networkResult.longitude,
  parameters: {},
  solutions: ['Géothermie', 'Solaire thermique'],
};
const scenarioProps = { cancellationToken: '00000000-0000-4000-8000-000000000001', savedAt: '2026-12-22T12:00:00Z' };
export const immediateScenarios = defineEmailScenarios<typeof ResultEmail>({
  renouvelable: { label: 'Résultat multi-ENR', props: { ...scenarioProps, result: renewableResult } },
  reseau: { label: 'Résultat réseau de chaleur', props: { ...scenarioProps, result: networkResult } },
  ville: {
    label: 'Résultat à l’échelle de la commune',
    props: {
      ...scenarioProps,
      result: { ...networkResult, cityNetwork: { basedOnCity: true, cityHasFuturNetwork: false, cityHasNetwork: true } },
    },
  },
});
export const reminderScenarios = defineEmailScenarios<typeof ResultEmail>({
  ccrt: {
    label: 'Territoire couvert par un CCRT',
    props: { ...scenarioProps, isCcrtCovered: true, reminder: true, result: renewableResult },
  },
  eloigne: { label: 'Réseau éloigné', props: { ...scenarioProps, reminder: true, result: { ...networkResult, distanceCategory: 'far' } } },
  franceRenov: { label: 'Territoire non couvert', props: { ...scenarioProps, reminder: true, result: renewableResult } },
  intermediaire: {
    label: 'Réseau intermédiaire',
    props: { ...scenarioProps, reminder: true, result: { ...networkResult, distanceCategory: 'intermediate' } },
  },
  proche: { label: 'Réseau proche', props: { ...scenarioProps, reminder: true, result: networkResult } },
});
