import { businessRules } from '@/modules/app/business-rules';

import type { ResultDistance, SavedResultInput, SavedResultSnapshot } from './constants';

/** Uses the same distance boundaries as the demand confirmation, including Paris. */
export const getResultDistance = (distance: number | null, cityCode: string): ResultDistance => {
  const isParis = cityCode.startsWith('75');
  const close = isParis ? businessRules.veryEligibleDistanceParis.value : businessRules.veryEligibleDistanceDefault.value;
  const intermediate = isParis ? businessRules.eligibleDistanceParis.value : businessRules.eligibleDistanceDefault.value;
  return distance === null || distance >= intermediate ? 'far' : distance < close ? 'close' : 'intermediate';
};

/** Replaying a heat-network result always runs today's eligibility test. */
export const getSavedResultPath = (result: SavedResultInput) => {
  if (result.kind === 'heat-network') {
    return `/?${new URLSearchParams({ address: result.address, mode: 'raccordement', typeLogement: result.buildingType })}`;
  }
  const parameters = new URLSearchParams(result.parameters);
  parameters.set('adresse', result.address);
  parameters.set('typeLogement', result.buildingType);
  return `/chaleur-renouvelable/resultat?${parameters}`;
};

export const getRenewableResultPath = (result: SavedResultSnapshot) =>
  result.kind === 'renewable'
    ? getSavedResultPath(result)
    : `/chaleur-renouvelable?${new URLSearchParams({ adresse: result.address, typeLogement: result.buildingType })}`;
