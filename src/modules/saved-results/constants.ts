import { z } from 'zod';

import { heatingModeLabels, simulationParameterNames, TYPE_LOGEMENT_VALUES } from '@/modules/chaleur-renouvelable/constants';
import type { classifyConnectionDistance } from '@/services/eligibility';
import type { CityNetwork, HeatNetwork } from '@/types/HeatNetworksResponse';
import { ObjectKeys } from '@/utils/typescript';

const zResultAddress = z.object({
  address: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((address) => !/[\r\n<>@]|https?:\/\/|www\./iu.test(address), 'Adresse invalide.'),
  cityCode: z.string().regex(/^[0-9A-Z]{5}$/),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const zSavedResultInput = z.discriminatedUnion('kind', [
  zResultAddress
    .extend({
      buildingType: z.enum(TYPE_LOGEMENT_VALUES).optional(),
      heatingType: z.enum(['collectif', 'individuel']).optional(),
      isCity: z.boolean().optional(),
      kind: z.literal('heat-network'),
    })
    .refine((result) => result.buildingType || result.heatingType, 'Indiquez le type de bâtiment ou le mode de chauffage.'),
  zResultAddress.extend({
    buildingType: z.enum(TYPE_LOGEMENT_VALUES),
    kind: z.literal('renewable'),
    parameters: z.partialRecord(z.enum(simulationParameterNames), z.string().max(512)),
    solutionIds: z.array(z.enum(ObjectKeys(heatingModeLabels))).max(3),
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
type NetworkInput = Extract<SavedResultInput, { kind: 'heat-network' }>;
export type RenewableSnapshot = Omit<Extract<SavedResultInput, { kind: 'renewable' }>, 'solutionIds'> & { solutions: string[] };
export type NetworkSnapshot = NetworkInput &
  (
    | { isCity: true; cityNetwork: CityNetwork; distanceCategory: 'far' }
    | ({ isCity?: false; network: HeatNetwork } & ReturnType<typeof classifyConnectionDistance>)
  );
export type SavedResultSnapshot = NetworkSnapshot | RenewableSnapshot;
