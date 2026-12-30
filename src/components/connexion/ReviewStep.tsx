import type { ReactNode } from 'react';

import Button from '@/components/ui/Button';
import Link from '@/components/ui/Link';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import { accessLabels, isNetwork } from '@/modules/permissions/access';
import type { AccessDraft } from '@/modules/permissions/client/AccessSteps';
import { structureTypesFormLabels } from '@/modules/users/constants';

import { type Consent, type Identity, type Step, zConsent } from './registration';

type ReviewStepProps = {
  identity: Identity;
  draft?: AccessDraft;
  defaultValues: Consent;
  onEdit: (values: Consent, step: Step) => void;
  onSend: (values: Consent) => Promise<void>;
};

/**
 * Shows only the information the applicant can review, never the password.
 */
export default function ReviewStep({ identity, draft, defaultValues, onEdit, onSend }: ReviewStepProps) {
  const form = useAppForm({ ...schemaValidation(zConsent), defaultValues, onSubmit: ({ value }) => onSend(value) });
  const edit = (step: Step) => onEdit(form.state.values, step);
  return (
    <Form form={form} className="space-y-4">
      <ReviewSection
        title="Vos coordonnées"
        onEdit={() => edit(1)}
        rows={[
          ['Nom', identity.last_name],
          ['Prénom', identity.first_name],
          ['Email', identity.email],
          ['Téléphone', identity.phone],
          ['Mot de passe', '••••••••••••'],
        ]}
      />
      <ReviewSection
        title="Votre structure"
        onEdit={() => edit(2)}
        rows={[
          [
            'Type',
            identity.structure_type === 'autre'
              ? identity.structure_other
              : identity.structure_type && structureTypesFormLabels[identity.structure_type],
          ],
          ['SIRET', identity.entreprise?.siret],
          ['Nom', identity.structure_name],
        ]}
      />
      {draft && (
        <ReviewSection
          title="Périmètre demandé"
          onEdit={() => edit(3)}
          rows={
            draft.scopes.length
              ? draft.scopes.map((scope) => [
                  isNetwork(scope.type) ? 'Réseau de chaleur' : 'Territoire',
                  <>
                    {scope.label}
                    <div className="text-sm font-normal">
                      Réseaux de chaleur&nbsp;: <strong>{accessLabels[scope.rcu_access]}</strong>
                    </div>
                    {!isNetwork(scope.type) && (
                      <div className="text-sm font-normal">
                        Autres EnR&nbsp;: <strong>{accessLabels[scope.renewable_access]}</strong>
                      </div>
                    )}
                  </>,
                ])
              : [['Accès', 'Aucun périmètre demandé']]
          }
        >
          {draft.scopes.length > 0 && draft.comment && (
            <p className="mb-0 mt-3 whitespace-pre-line wrap-anywhere">
              Précisions&nbsp;: <strong>{draft.comment}</strong>
            </p>
          )}
        </ReviewSection>
      )}
      <form.AppField name="optin_newsletter">
        {(field) => (
          <field.CheckboxField small={false} label="Je souhaite recevoir la newsletter trimestrielle de France Chaleur Urbaine" />
        )}
      </form.AppField>
      <form.AppField name="accept_cgu">
        {(field) => (
          <field.CheckboxField
            small={false}
            label={
              <span>
                J’accepte les&nbsp;
                <Link href="/cgu" className="text-(--text-action-high-blue-france)" openInNewTab>
                  conditions générales d’utilisation
                </Link>{' '}
                et certifie l’exactitude des informations transmises.
              </span>
            }
          />
        )}
      </form.AppField>
      <div className="flex flex-wrap justify-end gap-2.5 pt-2">
        <Button type="button" size="large" priority="secondary" onClick={() => edit(!draft ? 2 : draft.scopes.length ? 4 : 3)}>
          Étape précédente
        </Button>
        <form.SubmitButton size="large">Envoyer ma demande</form.SubmitButton>
      </div>
    </Form>
  );
}

type ReviewSectionProps = { title: string; onEdit: () => void; rows: [string, ReactNode][]; children?: ReactNode };
/**
 * Groups the review fields with a direct link to their editing step.
 */
function ReviewSection({ title, onEdit, rows, children }: ReviewSectionProps) {
  return (
    <section className="border border-(--border-default-grey)">
      <div className="flex items-center justify-between gap-2 border-b border-(--border-plain-grey) bg-(--background-alt-grey) px-4 sm:px-6 py-3">
        <h3 className="text-base font-bold m-0">{title}</h3>
        <button
          type="button"
          aria-label={`Modifier — ${title}`}
          className="text-sm text-(--text-action-high-blue-france) underline"
          onClick={onEdit}
        >
          Modifier
        </button>
      </div>
      <div className="px-4 sm:px-6 py-3">
        <dl className="space-y-2">
          {rows.map(([label, value], index) => (
            <div key={`${label}-${index}`} className="grid sm:grid-cols-[8rem_1fr] sm:gap-5">
              <dt className="text-sm">{label}</dt>
              <dd className="m-0 font-bold wrap-anywhere">{value || 'Non renseigné'}</dd>
            </div>
          ))}
        </dl>
        {children}
      </div>
    </section>
  );
}
