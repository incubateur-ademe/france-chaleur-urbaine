import Select from '@/components/form/dsfr/Select';

import { ESPACE_EXTERIEUR_VALUES, type EspaceExterieur } from '../constants';

type OutdoorSpaceSelectProps = {
  value: EspaceExterieur | null;
  onChange: (value: EspaceExterieur) => void;
  className?: string;
  state?: 'default' | 'error';
  stateRelatedMessage?: string;
};

/**
 * Requires an explicit outdoor-space answer while preserving existing simulation URL values.
 */
export function OutdoorSpaceSelect({ value, onChange, className, state, stateRelatedMessage }: OutdoorSpaceSelectProps) {
  return (
    <Select
      label="Espaces extérieurs disponibles"
      className={className}
      state={state}
      stateRelatedMessage={stateRelatedMessage}
      placeholder="Indiquez vos espaces extérieurs disponibles"
      options={[
        { label: 'Cour / jardin / toit terrasse', value: 'jardinCours' },
        { label: 'Terrasse et/ou balcon', value: 'terrasseBalcon' },
        { label: 'Les deux', value: 'terrasseBalconEtJardinCours' },
        { label: 'Aucun espace extérieur', value: 'none' },
      ]}
      nativeSelectProps={{
        onChange: (event) => {
          const nextValue = ESPACE_EXTERIEUR_VALUES.find((option) => option === event.target.value);
          if (nextValue) {
            onChange(nextValue);
          }
        },
        required: true,
        value: value ?? '',
      }}
    />
  );
}
