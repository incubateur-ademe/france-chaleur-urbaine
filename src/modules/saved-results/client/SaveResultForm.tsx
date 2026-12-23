import { useStore } from '@tanstack/react-form';
import { useState } from 'react';

import Link from '@/components/ui/Link';
import { trackPostHogEvent } from '@/modules/analytics/client';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import { useFormTracking } from '@/modules/form/useFormTracking';
import trpc from '@/modules/trpc/client';

import { type SavedResultInput, zSaveResultContact } from '../constants';

type SaveResultFormProps = { result: SavedResultInput };

/** Separate from demand submission: only saves a result and schedules its unique reminder. */
export function SaveResultForm({ result }: SaveResultFormProps) {
  const [sent, setSent] = useState(false);
  const save = trpc.savedResults.save.useMutation();
  const form = useAppForm({
    ...schemaValidation(zSaveResultContact),
    defaultValues: { acceptedTerms: true, email: '' },
    onSubmit: async ({ value }) => {
      await save.mutateAsync({ ...value, result });
      trackPostHogEvent('result:shared', { method: 'email', result_type: result.kind });
      setSent(true);
    },
  });
  useFormTracking(form, { formName: 'sauvegarde_resultat', source: result.kind });
  const acceptedTerms = useStore(form.store, (state) => state.values.acceptedTerms);
  if (sent) {
    return (
      <p role="status" className="mb-0">
        C’est envoyé&nbsp;! Pensez à vérifier vos spams.
      </p>
    );
  }
  return (
    <Form form={form} className="flex flex-col gap-3">
      <form.AppField name="email">
        {(field) => (
          <field.EmailField label="Email pour recevoir ce résultat" className="mb-0!" nativeInputProps={{ autoComplete: 'email' }} />
        )}
      </form.AppField>
      <form.AppField name="acceptedTerms">
        {(field) => (
          <field.CheckboxField
            label={
              <>
                J’accepte les{' '}
                <Link href="/cgu" isExternal>
                  conditions générales d’utilisation
                </Link>
              </>
            }
          />
        )}
      </form.AppField>
      <div>
        <form.SubmitButton priority="secondary" disabled={!acceptedTerms}>
          Recevoir mon résultat
        </form.SubmitButton>
      </div>
    </Form>
  );
}
