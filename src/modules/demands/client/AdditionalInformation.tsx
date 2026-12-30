import { useEffect, useMemo, useState } from 'react';

import Input from '@/components/form/dsfr/Input';
import type { Demand } from '@/modules/demands/types';
import debounce from '@/utils/debounce';

const managerFields = {
  Conso: 'Gestionnaire Conso',
  Logement: 'Gestionnaire Logement',
  'Surface en m2': 'Surface en m2',
} as const;
type Field = keyof typeof managerFields;
type ManagerField = (typeof managerFields)[Field];

export default function AdditionalInformation({
  demand,
  field,
  updateDemand,
  disabled = false,
}: {
  demand: Pick<Demand, 'id' | Field | ManagerField>;
  field: Field;
  updateDemand: (demandId: string, demand: Partial<Demand>) => void;
  disabled?: boolean;
}) {
  const key = managerFields[field];
  const saved = demand[key] === undefined ? demand[field] : demand[key];
  const [value, setValue] = useState(saved?.toString() ?? '');
  useEffect(() => setValue(saved?.toString() ?? ''), [saved, demand.id]);
  const save = useMemo(
    () => debounce((next: string) => updateDemand(demand.id, { [key]: next === '' ? null : Number(next) }), 500),
    [demand.id, updateDemand, key]
  );
  useEffect(() => () => save.cancel(), [save]);

  return (
    <div className="w-[100px]">
      <Input
        label=""
        disabled={disabled}
        size="sm"
        nativeInputProps={{
          'aria-label': field,
          onChange: (event) => {
            setValue(event.target.value);
            save(event.target.value);
          },
          type: 'number',
          value,
        }}
      />
    </div>
  );
}
