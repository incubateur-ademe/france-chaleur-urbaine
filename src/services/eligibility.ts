import { businessRules } from '@/modules/app/business-rules';

export const getNetworkEligibilityDistances = (networkId: string) => getDistanceThresholds(['7501C', '7511C'].includes(networkId));

const getDistanceThresholds = (isParis: boolean) =>
  isParis
    ? { eligibleDistance: businessRules.eligibleDistanceParis.value, veryEligibleDistance: businessRules.veryEligibleDistanceParis.value }
    : {
        eligibleDistance: businessRules.eligibleDistanceDefault.value,
        veryEligibleDistance: businessRules.veryEligibleDistanceDefault.value,
      };

/** Confirmation and follow-up emails use inclusive distance thresholds for the building's department. */
export const classifyConnectionDistance = (distance: number | null | undefined, isParis: boolean) => {
  const { veryEligibleDistance, eligibleDistance } = getDistanceThresholds(isParis);
  const distanceCategory =
    distance == null || distance > eligibleDistance ? 'far' : distance <= veryEligibleDistance ? 'close' : 'intermediate';
  return { closeDistance: veryEligibleDistance, distanceCategory } as const;
};
