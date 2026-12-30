import { defineEmailScenarios } from '@/modules/email/scenarios';
import type { SavedResultSnapshot } from '@/modules/saved-results/constants';

import type ResultEmail from './resultat';

const networkResult = {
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
} satisfies SavedResultSnapshot;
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
  chauffageIndividuel: {
    label: 'Chauffage individuel sans type de bâtiment',
    props: { ...scenarioProps, result: { ...networkResult, buildingType: undefined, heatingType: 'individuel' } },
  },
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
