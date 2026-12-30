import type { z } from 'zod';

import Button from '@/components/ui/Button';
import { SegmentedButtons } from '@/components/ui/SegmentedButtons';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import trpc from '@/modules/trpc/client';

import { accessLabels, isNetwork, referralLevels, zReferralRequest } from '../access';
import { AccessDialog } from './AccessDialog';
import { PermissionHelp } from './PermissionHelp';

type ReferralFormProps = {
  target: Pick<z.input<typeof zReferralRequest>, 'type' | 'resource_id'>;
  scopeName: string;
  onClose: () => void;
  done: () => void;
};

/**
 * Suggests a contact for the scope selected in the perimeter list.
 */
export default function ReferralForm({ target, scopeName, onClose, done }: ReferralFormProps) {
  const utils = trpc.useUtils();
  const refer = trpc.permissions.access.refer.useMutation({ onSuccess: () => utils.permissions.access.suggestedReferrals.invalidate() });
  const defaultValues: z.input<typeof zReferralRequest> = {
    ...target,
    contact: { email: '', first_name: '', last_name: '' },
    rcu_access: 'read',
  };
  const form = useAppForm({
    ...schemaValidation(zReferralRequest),
    defaultValues,
    onSubmit: async ({ value }) => {
      await refer.mutateAsync(value);
      done();
    },
  });
  return (
    <AccessDialog
      title="Suggérer un référent"
      description="La personne recevra une invitation à créer son compte une fois la suggestion validée par l’équipe."
      onClose={onClose}
    >
      <Form form={form} className="space-y-6">
        <div className="grid gap-y-4 sm:grid-cols-2 sm:gap-x-2.5 [&_.fr-input-group]:mb-0">
          <form.AppField name="contact.first_name">{(field) => <field.TextField label="Prénom" />}</form.AppField>
          <form.AppField name="contact.last_name">{(field) => <field.TextField label="Nom" />}</form.AppField>
          <form.AppField name="contact.email">
            {(field) => (
              <field.EmailField className="sm:col-span-2" label="Adresse email" nativeInputProps={{ placeholder: 'nom@exploitant.fr' }} />
            )}
          </form.AppField>
        </div>
        <PermissionHelp />
        <section className="border border-(--background-alt-grey-active)">
          <h3 className="m-0 bg-(--background-contrast-blue-france) px-4 py-2 text-lg font-medium">
            {isNetwork(target.type) ? 'Réseau de chaleur' : 'Territoire'}
          </h3>
          <div className="p-4">
            <span className="fr-tag wrap-anywhere">{scopeName}</span>
            <div className="mt-4 mb-2 font-medium">Raccordement aux réseaux de chaleur</div>
            <form.AppField name="rcu_access">
              {(field) => (
                <SegmentedButtons
                  label="Raccordement aux réseaux de chaleur"
                  options={referralLevels}
                  labels={accessLabels}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.AppField>
          </div>
        </section>
        <div className="flex flex-col-reverse gap-4 sm:flex-row sm:justify-end">
          <Button type="button" priority="secondary" size="large" onClick={onClose}>
            Annuler
          </Button>
          <form.SubmitButton size="large">Envoyer la suggestion</form.SubmitButton>
        </div>
      </Form>
    </AccessDialog>
  );
}
