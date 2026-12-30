import { businessRules } from '@/modules/app/business-rules';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';

import { type Personal, zPersonal } from './registration';

type PersonalStepProps = { defaultValues: Personal; onSubmit: (values: Personal) => void };

/**
 * Collects the contact details and password without submitting them to the server.
 */
export default function PersonalStep({ defaultValues, onSubmit }: PersonalStepProps) {
  const form = useAppForm({ ...schemaValidation(zPersonal), defaultValues, onSubmit: ({ value }) => onSubmit(value) });
  return (
    <Form form={form} className="grid gap-3 [&_.fr-input-group]:mb-0 [&_.fr-password]:mb-0">
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-2.5">
        <form.AppField name="last_name">
          {(field) => <field.TextField label="Nom" nativeInputProps={{ autoComplete: 'family-name' }} />}
        </form.AppField>
        <form.AppField name="first_name">
          {(field) => <field.TextField label="Prénom" nativeInputProps={{ autoComplete: 'given-name' }} />}
        </form.AppField>
      </div>
      <form.AppField name="email">
        {(field) => (
          <field.EmailField
            label="Email"
            hintText="Utilisez de préférence votre adresse professionnelle. Format attendu&nbsp;: nom@domaine.fr"
          />
        )}
      </form.AppField>
      <form.AppField name="phone">
        {(field) => (
          <field.PhoneField
            label="Téléphone"
            hintText="Ex.&nbsp;: 06 23 45 67 89. Numéro de téléphone sur lequel vous êtes joignable par nos équipes."
            nativeInputProps={{ placeholder: '' }}
          />
        )}
      </form.AppField>
      <form.AppField name="password">
        {(field) => <field.PasswordField label="Mot de passe" nativeInputProps={{ autoComplete: 'new-password' }} />}
      </form.AppField>
      <p className="fr-info-text m-0">{businessRules.passwordMinLength.display} minimum</p>
      <div className="flex justify-end mt-3">
        <form.SubmitButton size="large">Continuer</form.SubmitButton>
      </div>
    </Form>
  );
}
