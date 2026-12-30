import useInitialSearchParam from '@/hooks/useInitialSearchParam';
import useUserInfo from '@/modules/app/client/hooks/useUserInfo';
import { TYPE_LOGEMENT_VALUES } from '@/modules/chaleur-renouvelable/constants';

import { type HomeFormValues, heatingTypeToTypeLogement, parseHeatingParam, typeLogementToHeatingType } from '../home-form';

/**
 * Initial state of the home address test: the partner iframe hand-off (`?address=&heating=`)
 * wins over what the visitor entered on a previous visit (`user-info` local storage).
 */
export function useHomeFormInitialValues() {
  const urlAddress = useInitialSearchParam('address');
  const urlBuildingType = useInitialSearchParam('typeLogement');
  const buildingType = TYPE_LOGEMENT_VALUES.find((value) => value === urlBuildingType);
  const urlHeating =
    parseHeatingParam(useInitialSearchParam('heating')) ?? (buildingType ? typeLogementToHeatingType(buildingType) : undefined);
  const heatingOnlyReplay = urlAddress && !buildingType ? urlHeating : undefined;
  const { userInfo } = useUserInfo();

  const defaultValues: HomeFormValues = {
    espaceExterieur: null,
    geoAddress: undefined,
    typeLogement: heatingOnlyReplay ? '' : (buildingType ?? heatingTypeToTypeLogement(urlHeating ?? userInfo.heatingType)),
    typeRadiateur: '',
  };

  return {
    /** Address only known by its label: prefills the input, the BAN feature is rebuilt separately. */
    addressLabel: urlAddress ?? userInfo.address ?? undefined,
    defaultValues,
    heatingOnlyReplay,
    /** Both iframe params present: the eligibility test runs as soon as the address feature is rebuilt. */
    shouldAutoSubmit: Boolean(urlAddress && (urlHeating || buildingType)),
    urlHeating,
  };
}
