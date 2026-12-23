import { z } from 'zod';

import { TYPE_LOGEMENT_VALUES } from '@/modules/chaleur-renouvelable/constants';
import type { CityNetwork, HeatNetwork } from '@/types/HeatNetworksResponse';

export const simulationParameterNames = [
  'adresse',
  'dpe',
  'espaceExterieur',
  'habitantsMoyen',
  'modeEauChaudeSanitaire',
  'nbLogements',
  'surfaceMoyenne',
  'typeLogement',
  'typeRadiateur',
  'construction_id',
  'originDemandId',
] as const;

const zResultAddress = z.object({
  address: z.string().trim().min(1).max(300),
  buildingType: z.enum(TYPE_LOGEMENT_VALUES),
  cityCode: z.string().regex(/^[0-9A-Z]{5}$/),
  isCity: z.boolean().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const zSavedResultInput = z.discriminatedUnion('kind', [
  zResultAddress.extend({ kind: z.literal('heat-network') }),
  zResultAddress.extend({
    kind: z.literal('renewable'),
    parameters: z.partialRecord(z.enum(simulationParameterNames), z.string().max(512)),
    solutions: z.array(z.string().trim().min(1).max(150)).max(10),
  }),
]);
export const zSaveResultContact = z.object({
  acceptedTerms: z.boolean().refine((value) => value, 'Vous devez accepter les conditions générales d’utilisation.'),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Veuillez renseigner une adresse email valide.')),
});
export const zSaveResult = zSaveResultContact.extend({ result: zSavedResultInput });
export const zCancelResultReminder = z.object({ token: z.uuid() });

export type SavedResultInput = z.infer<typeof zSavedResultInput>;
export type SaveResultInput = z.infer<typeof zSaveResult>;
export type ResultDistance = 'close' | 'intermediate' | 'far';
export type SavedResultSnapshot = SavedResultInput & {
  network?: HeatNetwork;
  cityNetwork?: CityNetwork;
  distanceCategory?: ResultDistance;
  closeDistance?: number;
};
