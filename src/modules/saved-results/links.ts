import type { NetworkSnapshot, SavedResultInput, SavedResultSnapshot } from './constants';

/** Replaying a heat-network result always runs today's eligibility test. */
export const getSavedResultPath = (result: SavedResultInput | SavedResultSnapshot) => {
  if (result.kind === 'heat-network') {
    const parameters = new URLSearchParams({ address: result.address, mode: 'raccordement' });
    if (result.buildingType) {
      parameters.set('typeLogement', result.buildingType);
    } else if (result.heatingType) {
      parameters.set('heating', result.heatingType);
    }
    return `/?${parameters}`;
  }
  const parameters = new URLSearchParams(result.parameters);
  parameters.set('adresse', result.address);
  parameters.set('typeLogement', result.buildingType);
  return `/chaleur-renouvelable/resultat?${parameters}`;
};

export const getRenewableResultPath = (result: NetworkSnapshot) => {
  const parameters = new URLSearchParams({ adresse: result.address });
  if (result.buildingType) {
    parameters.set('typeLogement', result.buildingType);
  }
  return `/chaleur-renouvelable?${parameters}`;
};
