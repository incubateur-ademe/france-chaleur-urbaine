import { describe, expect, it } from 'vitest';

import { businessRules } from '@/modules/app/business-rules';
import { classifyConnectionDistance } from '@/services/eligibility';

import type { SavedResultInput } from './constants';
import { getSavedResultPath } from './links';

const result = {
  address: '10 rue de Rivoli, 75001 Paris',
  buildingType: 'maison_individuelle',
  cityCode: '75101',
  kind: 'heat-network',
  latitude: 48.8566,
  longitude: 2.3522,
} satisfies SavedResultInput;

describe('saved result replay', () => {
  it('preserves the exact building type and address, forcing the network journey', () => {
    const path = new URL(getSavedResultPath(result), 'https://example.fr');
    expect({ parameters: Object.fromEntries(path.searchParams), pathname: path.pathname }).toStrictEqual({
      parameters: { address: result.address, mode: 'raccordement', typeLogement: 'maison_individuelle' },
      pathname: '/',
    });
  });
  it('uses the saved parameters but keeps the result address and building type authoritative', () => {
    const path = new URL(
      getSavedResultPath({
        ...result,
        kind: 'renewable',
        parameters: { adresse: 'Other address', construction_id: 'building', typeLogement: 'other', typeRadiateur: 'radiateur-eau' },
        solutionIds: [],
      }),
      'https://example.fr'
    );
    expect({ parameters: Object.fromEntries(path.searchParams), pathname: path.pathname }).toStrictEqual({
      parameters: {
        adresse: result.address,
        construction_id: 'building',
        typeLogement: result.buildingType,
        typeRadiateur: 'radiateur-eau',
      },
      pathname: '/chaleur-renouvelable/resultat',
    });
  });
});

describe.each([
  { cityCode: '75101', close: businessRules.veryEligibleDistanceParis.value, intermediate: businessRules.eligibleDistanceParis.value },
  { cityCode: '69123', close: businessRules.veryEligibleDistanceDefault.value, intermediate: businessRules.eligibleDistanceDefault.value },
])('confirmation distance boundaries for $cityCode', ({ cityCode, close, intermediate }) => {
  it.each([
    { distance: null, expected: 'far' },
    { distance: 0, expected: 'close' },
    { distance: close - 1, expected: 'close' },
    { distance: close, expected: 'close' },
    { distance: close + 1, expected: 'intermediate' },
    { distance: intermediate - 1, expected: 'intermediate' },
    { distance: intermediate, expected: 'intermediate' },
    { distance: intermediate + 1, expected: 'far' },
  ])('$distance -> $expected', ({ distance, expected }) => {
    expect(classifyConnectionDistance(distance, cityCode.startsWith('75')).distanceCategory).toStrictEqual(expected);
  });
});
