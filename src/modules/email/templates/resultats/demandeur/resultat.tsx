import { typeLogementOptions } from '@/modules/chaleur-renouvelable/constants';
import { Button, Layout, Link, Note, SummaryTable, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';
import type { NetworkSnapshot, RenewableSnapshot, SavedResultSnapshot } from '@/modules/saved-results/constants';
import { getRenewableResultPath, getSavedResultPath } from '@/modules/saved-results/links';
import type { HeatNetwork } from '@/types/HeatNetworksResponse';

type ResultEmailProps = {
  result: SavedResultSnapshot;
  cancellationToken: string;
  savedAt: string;
  reminder?: boolean;
  isCcrtDemandEligible?: boolean;
};

type NetworkProps = { result: NetworkSnapshot; campaign: string };
type RenewableProps = { result: RenewableSnapshot; campaign: string };

/** Keep the variant in the campaign so acquisition survives navigation to a demand form. */
export default function ResultEmail({
  result,
  cancellationToken,
  savedAt,
  reminder = false,
  isCcrtDemandEligible = false,
}: ResultEmailProps) {
  const variant =
    result.kind === 'heat-network'
      ? result.isCity
        ? 'network_city'
        : `network_${result.distanceCategory}`
      : !reminder
        ? 'renewable'
        : isCcrtDemandEligible
          ? 'renewable_ccrt'
          : 'renewable_france_renov';
  const campaign = `resultats.demandeur.${reminder ? 'rappel' : 'envoi'}-resultat.${variant}`;
  return (
    <Layout>
      <Text>Bonjour,</Text>
      {result.kind === 'heat-network' ? (
        reminder ? (
          <NetworkReminder result={result} campaign={campaign} />
        ) : (
          <NetworkResult result={result} campaign={campaign} />
        )
      ) : reminder ? (
        <RenewableReminder result={result} campaign={campaign} eligible={isCcrtDemandEligible} />
      ) : (
        <RenewableResult result={result} campaign={campaign} />
      )}
      {reminder ? (
        <Text>
          Vous avez déjà fait une demande avec une autre adresse email, ou votre projet n’est plus d’actualité&nbsp;? Vous pouvez ignorer ce
          message&nbsp;: c’est le seul rappel que vous recevrez.
        </Text>
      ) : (
        <Text>
          Une question&nbsp;? Vous pouvez contacter l’équipe France Chaleur Urbaine via le{' '}
          <Link href="/contact" campaign={campaign} content="contact">
            formulaire de contact
          </Link>
          .
        </Text>
      )}
      <Text>
        Bien cordialement,
        <br />
        L’équipe France Chaleur Urbaine
      </Text>
      <Note>
        {reminder ? (
          <>
            Vous recevez cet email car vous avez demandé à recevoir votre résultat le{' '}
            {new Date(savedAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })} sur France Chaleur Urbaine.
          </>
        ) : (
          <>
            Vous recevez cet email car votre adresse a été saisie pour recevoir un résultat sur France Chaleur Urbaine. Si vous n’êtes pas à
            l’origine de cette demande, vous pouvez ignorer ce message.
          </>
        )}{' '}
        <Link href={`/annuler-rappel-resultat?token=${cancellationToken}`}>Annuler ce rappel</Link>.
      </Note>
    </Layout>
  );
}

function NetworkResult({ result, campaign }: NetworkProps) {
  const path = getSavedResultPath(result);
  return (
    <>
      <Text>
        Voici le résultat de votre test sur France Chaleur Urbaine pour le <strong>{result.address}</strong> (
        {typeLogementOptions.find((option) => option.value === result.buildingType)?.label})&nbsp;:
      </Text>
      {result.isCity ? (
        <Text>
          {result.cityNetwork.cityHasNetwork
            ? 'Un réseau de chaleur passe dans cette ville.'
            : result.cityNetwork.cityHasFuturNetwork
              ? 'Un réseau de chaleur est en projet dans cette ville.'
              : 'Il n’y a pour le moment pas de réseau de chaleur dans cette ville.'}{' '}
          Renseignez une adresse précise pour connaître le potentiel de raccordement de votre bâtiment.
        </Text>
      ) : (
        <>
          <SummaryTable
            rows={[
              ['Potentiel de raccordement', getNetworkPotential(result.network)],
              ['Réseau le plus proche', result.network.name],
              ['Distance à vol d’oiseau', result.network.distance == null ? null : `${result.network.distance} m`],
              ['Gestionnaire', result.network.gestionnaire],
            ]}
          />
          {result.network.inPDP && (
            <Text>
              Votre adresse est dans le périmètre de développement prioritaire du réseau&nbsp;: une obligation de raccordement peut exister.{' '}
              <Link href="/ressources/obligations-raccordement" campaign={campaign} content="obligation">
                En savoir plus
              </Link>
            </Text>
          )}
        </>
      )}
      <Button href={path} campaign={campaign} content="revoir-resultat">
        Revoir mon résultat
      </Button>
      {!result.isCity &&
        (result.network.isEligible || result.network.hasNoTraceNetwork ? (
          <>
            <Text>
              Prochaine étape&nbsp;: demandez une étude du potentiel de raccordement, gratuite et sans engagement. Le gestionnaire vous
              recontactera pour confirmer la faisabilité et vous donner une première estimation financière.
            </Text>
            <Button href={`${path}#demande-etude`} campaign={campaign} content="demander-etude">
              Demander une étude
            </Button>
          </>
        ) : (
          <>
            <Text>D’autres solutions de chauffage renouvelable existent.</Text>
            <DiscoverSolutions result={result} campaign={campaign} />
          </>
        ))}
    </>
  );
}

function getNetworkPotential(network: HeatNetwork) {
  if (network.hasNoTraceNetwork) {
    return 'Réseau présent dans la commune, distance à confirmer';
  }
  if (!network.isEligible) {
    return 'Pas de réseau à proximité pour le moment';
  }
  if (network.futurNetwork) {
    return 'Réseau en projet à proximité';
  }
  return network.distance !== null && network.veryEligibleDistance !== null && network.distance <= network.veryEligibleDistance
    ? 'Favorable : réseau à proximité immédiate'
    : 'Envisageable : réseau assez proche';
}

function DiscoverSolutions({ result, campaign }: NetworkProps) {
  return (
    <Button href={getRenewableResultPath(result)} campaign={campaign} content="decouvrir-solutions">
      Découvrir les solutions adaptées à mon bâtiment
    </Button>
  );
}

function NetworkReminder({ result, campaign }: NetworkProps) {
  const intro = (
    <>
      Il y a 3 mois, vous avez testé l’adresse <strong>{result.address}</strong> sur France Chaleur Urbaine.
    </>
  );
  if (result.distanceCategory === 'far') {
    return (
      <>
        <Text>
          {intro}{' '}
          {result.isCity
            ? 'Une adresse précise est nécessaire pour connaître le potentiel de raccordement de votre bâtiment.'
            : result.network.isEligible || result.network.hasNoTraceNetwork
              ? 'Le potentiel de raccordement de votre bâtiment reste à confirmer auprès du gestionnaire.'
              : 'Il n’existe pas de réseau de chaleur à proximité de votre bâtiment à ce jour.'}
        </Text>
        <Text>
          <strong>Il existe d’autres solutions</strong> pour bénéficier d’un mode de chauffage plus performant et plus écologique. En moins
          d’une minute, notre simulateur identifie les solutions les plus adaptées à votre bâtiment et à son environnement.
        </Text>
        <DiscoverSolutions result={result} campaign={campaign} />
      </>
    );
  }
  return (
    <>
      {result.distanceCategory === 'close' ? (
        <>
          <Text>
            {intro} Votre bâtiment est situé <strong>à proximité d’un réseau de chaleur (moins de {result.closeDistance}&nbsp;m)</strong>.
            Si votre immeuble est chauffé collectivement, il s’agit du cas le plus favorable pour un raccordement.
          </Text>
          <Text>
            La prochaine étape est de demander une étude du potentiel de raccordement, gratuite et sans engagement. Nous transmettons votre
            demande au gestionnaire du réseau le plus proche. Il vous recontactera pour confirmer la faisabilité technique et vous fournir
            une première estimation financière, de quoi présenter un projet concret à votre syndic ou en assemblée générale.
          </Text>
        </>
      ) : (
        <>
          <Text>
            {intro} Votre bâtiment <strong>n’est pas à proximité immédiate d’un réseau de chaleur</strong>, mais il reste suffisamment
            proche pour qu’un raccordement soit envisageable.
          </Text>
          <Text>
            Seul le gestionnaire du réseau pourra vous le confirmer&nbsp;: demandez une étude du potentiel de raccordement, gratuite et sans
            engagement. Il vous recontactera pour confirmer la faisabilité technique et vous fournir une première estimation financière.
          </Text>
        </>
      )}
      <Button href={`${getSavedResultPath(result)}#demande-etude`} campaign={campaign} content="demander-etude">
        Demander une étude du potentiel de raccordement
      </Button>
      <Text>
        Pour préparer votre projet, vous pouvez aussi{' '}
        <Link href="/documentation/guide-france-chaleur-urbaine.pdf" campaign={campaign} content="guide">
          télécharger notre guide
        </Link>
        , qui récapitule les grandes étapes pour se raccorder à un réseau de chaleur et les principales aides financières disponibles.
      </Text>
    </>
  );
}

function Solutions({ solutions }: Pick<RenewableSnapshot, 'solutions'>) {
  return solutions.length ? (
    <>
      <Text>Les solutions les plus compatibles identifiées par le simulateur&nbsp;:</Text>
      <ul>
        {solutions.map((solution) => (
          <li key={solution}>{solution}</li>
        ))}
      </ul>
    </>
  ) : (
    <Text>Aucune solution n’a été identifiée avec les paramètres saisis.</Text>
  );
}

function RenewableResult({ result, campaign }: RenewableProps) {
  return (
    <>
      <Text>
        Vous avez demandé à recevoir le résultat de votre test sur France Chaleur Urbaine pour le <strong>{result.address}</strong>.
      </Text>
      <Solutions solutions={result.solutions} />
      <Button href={getSavedResultPath(result)} campaign={campaign} content="revoir-resultat">
        Voir ma simulation
      </Button>
    </>
  );
}

function RenewableReminder({ result, campaign, eligible }: RenewableProps & { eligible: boolean }) {
  return (
    <>
      <Text>
        Il y a 3 mois, vous avez simulé les solutions de chauffage renouvelable pour le <strong>{result.address}</strong>.
      </Text>
      <Solutions solutions={result.solutions} />
      <Text>
        {eligible
          ? 'La prochaine étape est d’échanger avec le conseiller chaleur renouvelable de votre territoire. Ce conseiller du service public, neutre et gratuit, fait le point sur votre projet et vous accompagne dans les prochaines étapes.'
          : 'Pour avancer, échangez avec un·e conseiller·ère France Rénov’, qui vous accompagnera gratuitement dans votre projet.'}
      </Text>
      <Button
        href={`${getSavedResultPath(result)}&contact=conseiller#help-ademe`}
        campaign={campaign}
        content={eligible ? 'demander-accompagnement' : 'france-renov'}
      >
        {eligible ? 'Demander un accompagnement' : 'Trouver mon conseiller France Rénov’'}
      </Button>
      <Text>
        Pour préparer l’échange, vous pouvez réunir les factures ou relevés de consommation d’énergie, le dernier procès-verbal d’assemblée
        générale et, si vous en avez un, votre audit énergétique.
      </Text>
    </>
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
  projet: {
    label: 'Réseau en projet sans distance',
    props: {
      ...scenarioProps,
      result: {
        ...networkResult,
        distanceCategory: 'far',
        network: { ...networkResult.network, distance: null, futurNetwork: true, inPDP: false },
      },
    },
  },
  renouvelable: { label: 'Résultat multi-ENR', props: { ...scenarioProps, result: renewableResult } },
  reseau: { label: 'Résultat réseau de chaleur', props: { ...scenarioProps, result: networkResult } },
  sansTrace: {
    label: 'Réseau sans tracé',
    props: {
      ...scenarioProps,
      result: {
        ...networkResult,
        distanceCategory: 'far',
        network: { ...networkResult.network, distance: null, hasNoTraceNetwork: true, inPDP: false, isEligible: false },
      },
    },
  },
  ville: {
    label: 'Résultat à l’échelle de la commune',
    props: {
      ...scenarioProps,
      result: {
        ...networkResult,
        cityNetwork: { basedOnCity: true, cityHasFuturNetwork: false, cityHasNetwork: true },
        distanceCategory: 'far',
        isCity: true,
      },
    },
  },
});
export const reminderScenarios = defineEmailScenarios<typeof ResultEmail>({
  ccrt: {
    label: 'Territoire couvert par un CCRT',
    props: { ...scenarioProps, isCcrtDemandEligible: true, reminder: true, result: renewableResult },
  },
  eloigne: {
    label: 'Réseau éloigné',
    props: {
      ...scenarioProps,
      reminder: true,
      result: {
        ...networkResult,
        distanceCategory: 'far',
        network: { ...networkResult.network, distance: 520, inPDP: false, isEligible: false },
      },
    },
  },
  franceRenov: { label: 'Territoire non couvert', props: { ...scenarioProps, reminder: true, result: renewableResult } },
  intermediaire: {
    label: 'Réseau intermédiaire',
    props: { ...scenarioProps, reminder: true, result: { ...networkResult, distanceCategory: 'intermediate' } },
  },
  proche: { label: 'Réseau proche', props: { ...scenarioProps, reminder: true, result: networkResult } },
});
