import type { NetworkSnapshot, SavedResultInput, SavedResultSnapshot } from './constants';

/** Replaying a heat-network result always runs today's eligibility test. */
export const getSavedResultPath = (result: SavedResultInput | SavedResultSnapshot) => {
  if (result.kind === 'heat-network') {
    return `/?${new URLSearchParams({ address: result.address, mode: 'raccordement', typeLogement: result.buildingType })}`;
  }
  const parameters = new URLSearchParams(result.parameters);
  parameters.set('adresse', result.address);
  parameters.set('typeLogement', result.buildingType);
  return `/chaleur-renouvelable/resultat?${parameters}`;
};

export const getRenewableResultPath = (result: NetworkSnapshot) =>
  `/chaleur-renouvelable?${new URLSearchParams({ adresse: result.address, typeLogement: result.buildingType })}`;
