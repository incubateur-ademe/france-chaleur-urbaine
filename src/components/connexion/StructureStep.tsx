import { useStore } from '@tanstack/react-form';

import Button from '@/components/ui/Button';
import { EntrepriseField } from '@/modules/form/EntrepriseField';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import { structureTypesFormLabels, zIdentitySchema } from '@/modules/users/constants';

import type { Identity } from './registration';

const structureTypeOptions = (
  [
    'gestionnaire_reseaux',
    'collectivite',
    'gestionnaire_parc_tertiaire',
    'ccrt',
    'bailleur_social',
    'bureau_etudes',
    'alec',
    'mandataire_cee',
    'syndic_copropriete',
    'autre',
  ] as const
).map((value) => ({ label: structureTypesFormLabels[value], nativeInputProps: { value } }));
type StructureStepProps = { defaultValues: Identity; onChangeStep: (values: Identity, back: boolean) => void };

/**
 * Keeps manual entry available when the directory cannot identify an establishment.
 */
export default function StructureStep({ defaultValues, onChangeStep }: StructureStepProps) {
  const form = useAppForm({ ...schemaValidation(zIdentitySchema), defaultValues, onSubmit: ({ value }) => onChangeStep(value, false) });
  const structureType = useStore(form.store, (state) => state.values.structure_type);
  const entreprise = useStore(form.store, (state) => state.values.entreprise);
  return (
    <Form form={form} className="grid gap-4 [&_.fr-input-group]:mb-0">
      <form.AppField name="structure_type">
        {(field) => (
          <field.RadioField
            label="Type de structure"
            options={structureTypeOptions}
            classes={{
              content: 'grid sm:grid-cols-2 gap-4',
              inputGroup: 'fr-radio-rich m-0 w-full min-h-0 [&_label]:min-h-0',
              root: 'mb-0',
            }}
          />
        )}
      </form.AppField>
      {structureType === 'autre' && (
        <form.AppField name="structure_other">
          {(field) => <field.TextField label="Renseignez le type de structure" nativeInputProps={{ required: true }} />}
        </form.AppField>
      )}
      <form.AppField
        name="entreprise"
        listeners={{
          onChange: ({ value }) => {
            if (value || form.getFieldValue('structure_name') === entreprise?.nom_complet) {
              form.setFieldValue('structure_name', value?.nom_complet ?? '');
            }
          },
        }}
      >
        {(field) => (
          <field.CustomField
            Component={EntrepriseField}
            label="Numéro SIRET de la structure"
            hintText="14 chiffres. Le nom de la structure sera rempli automatiquement après sélection."
            displaySiret
            className={entreprise ? '[&_input]:shadow-[inset_0_-2px_0_0_var(--border-plain-success)]' : undefined}
          />
        )}
      </form.AppField>
      {entreprise && (
        <p role="status" className="fr-valid-text m-0">
          Structure trouvée dans l’annuaire des entreprises
        </p>
      )}
      <form.AppField name="structure_name">
        {(field) => <field.TextField label="Nom de la structure" hideOptionalLabel nativeInputProps={{ required: true }} />}
      </form.AppField>
      <div className="flex flex-wrap justify-end gap-2.5 mt-2">
        <Button type="button" size="large" priority="secondary" onClick={() => onChangeStep(form.state.values, true)}>
          Étape précédente
        </Button>
        <form.SubmitButton size="large">Continuer</form.SubmitButton>
      </div>
    </Form>
  );
}
