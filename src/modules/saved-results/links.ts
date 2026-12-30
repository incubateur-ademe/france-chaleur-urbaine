import type { NetworkSnapshot, SavedResultInput, SavedResultSnapshot } from './constants';

type CopyOnlySimulation = { kind: 'copy-only'; parameters: Record<string, string> };
export type ShareableSimulation = Extract<SavedResultInput, { kind: 'renewable' }> | CopyOnlySimulation;

/** Replaying a heat-network result always runs today's eligibility test. */
export const getSavedResultPath = (result: SavedResultInput | SavedResultSnapshot | CopyOnlySimulation) => {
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
  if (result.kind === 'renewable') {
    parameters.set('adresse', result.address);
    parameters.set('typeLogement', result.buildingType);
  }
  return `/chaleur-renouvelable/resultat?${parameters}`;
};

export const getRenewableResultPath = (result: NetworkSnapshot) => {
  const parameters = new URLSearchParams({ adresse: result.address });
  if (result.buildingType) {
    parameters.set('typeLogement', result.buildingType);
  }
  return `/chaleur-renouvelable?${parameters}`;
};
