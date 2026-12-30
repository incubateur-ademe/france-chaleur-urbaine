import { useState } from 'react';

import Button from '@/components/ui/Button';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import trpc from '@/modules/trpc/client';

import { zBuildingContact } from '../constants';
import type { Row } from './demand-list';
export function BuildingContact({ demand }: { demand: Row }) {
  const utils = trpc.useUtils();
  const update = trpc.demands.gestionnaire.update.useMutation();
  const [editing, setEditing] = useState(false);
  const form = useAppForm({
    ...schemaValidation(zBuildingContact),
    defaultValues: { SIRET: demand.SIRET ?? '', Syndic: demand.Syndic ?? '' },
    onSubmit: async ({ value }) => {
      await update.mutateAsync({ demandId: demand.id, values: value });
      await Promise.all([utils.demands.admin.list.invalidate(), utils.demands.gestionnaire.list.invalidate()]);
      setEditing(false);
    },
  });
  if (!editing) {
    return (
      <Button priority="tertiary no outline" size="small" iconId="fr-icon-edit-line" onClick={() => setEditing(true)}>
        Modifier le syndic et le SIRET
      </Button>
    );
  }
  return (
    <Form form={form} className="space-y-3">
      <form.AppField name="Syndic">{(f) => <f.TextField label="Syndic de copropriété" />}</form.AppField>
      <form.AppField name="SIRET">
        {(f) => <f.TextField label="SIRET" nativeInputProps={{ inputMode: 'numeric', maxLength: 14 }} />}
      </form.AppField>
      <Button
        type="button"
        priority="tertiary"
        onClick={() => {
          form.reset();
          setEditing(false);
        }}
      >
        Annuler
      </Button>{' '}
      <form.SubmitButton>Enregistrer</form.SubmitButton>
    </Form>
  );
}
