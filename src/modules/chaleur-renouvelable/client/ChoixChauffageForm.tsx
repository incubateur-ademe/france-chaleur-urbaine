import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

import Button from '@/components/ui/Button';
import { trackPostHogEvent } from '@/modules/analytics/client';
import type { BANAddressFeature } from '@/modules/ban/types';
import { useAddressEligibility } from '@/modules/chaleur-renouvelable/client/hooks/useAddressEligibility';
import { useChoixChauffageQueryParams } from '@/modules/chaleur-renouvelable/client/hooks/useChoixChauffageQueryParams';
import { SettingsTopFields } from '@/modules/chaleur-renouvelable/client/SettingsTopFields';
import { Form } from '@/modules/form/Form';
import { useAppForm } from '@/modules/form/useAppForm';
import { useStartSimulation } from '@/modules/simulation-tracking/client/useSimulationTracking';

/**
 * Starts a comparison only after all URL-backed landing inputs have an explicit answer.
 */
export default function ChoixChauffageForm() {
  const router = useRouter();
  const startSimulation = useStartSimulation();
  const chauffageQuery = useChoixChauffageQueryParams();
  const params = chauffageQuery.params;
  const handleAddressNotFound = useCallback(() => {
    chauffageQuery.setParams({ adresse: null });
  }, [chauffageQuery]);
  const { geoAddress, setGeoAddress, onSelectGeoAddress, resetEligibility } = useAddressEligibility(
    params.adresse ?? null,
    null,
    handleAddressNotFound
  );
  const isFormDisabled = !params.adresse || !geoAddress || !params.typeLogement || !params.typeRadiateur || !params.espaceExterieur;

  const form = useAppForm({
    onSubmit: async () => {
      if (isFormDisabled) {
        return;
      }
      trackPostHogEvent('fcr_landing:simulation_started', {
        address_filled: Boolean(params.adresse),
        emitter_type: params.typeRadiateur,
        heating_mode: params.typeLogement,
        outdoor_space: params.espaceExterieur,
        outdoor_space_required: true,
      });
      startSimulation();
      router.push(`/chaleur-renouvelable/resultat${window.location.search}`);
    },
  });

  return (
    <Form form={form}>
      <SettingsTopFields
        adresse={params.adresse ?? null}
        geoAddress={geoAddress}
        setGeoAddress={setGeoAddress}
        onSelectGeoAddress={(geoAddress?: BANAddressFeature) => {
          if (!geoAddress) {
            resetEligibility();
            return;
          }
          onSelectGeoAddress(geoAddress);
        }}
        typeLogement={params.typeLogement ?? null}
        espaceExterieur={params.espaceExterieur ?? null}
        typeRadiateur={params.typeRadiateur ?? null}
        setParams={chauffageQuery.setParams}
      />

      <div className="mt-5 flex flex-col items-stretch gap-3 md:flex-row md:items-center md:justify-end">
        <span className="w-full text-center md:w-auto md:text-left">
          Un <strong>service public</strong> gratuit, fiable et neutre
        </span>
        <Button
          className="w-full md:w-auto md:flex-none md:flex md:justify-center"
          size="medium"
          iconId="fr-icon-arrow-right-line"
          iconPosition="right"
          disabled={isFormDisabled}
          type="submit"
        >
          Comparer les solutions
        </Button>
      </div>
    </Form>
  );
}
