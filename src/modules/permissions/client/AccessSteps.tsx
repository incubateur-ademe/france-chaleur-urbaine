import { useDebouncedEffect } from '@react-hookz/web';
import { useStore } from '@tanstack/react-form';
import { useState } from 'react';

import Button from '@/components/ui/Button';
import { Form } from '@/modules/form/Form';
import { useAppForm } from '@/modules/form/useAppForm';
import trpc from '@/modules/trpc/client';
import cx from '@/utils/cx';

import { type AccessRequest, isNetwork, type ReviewedScope, zAccessRequest } from '../access';
import { permissionTypeLabels } from '../constants';
import { MAX_PERMISSIONS_PER_USER, permissionBoundsKey } from '../types';
import { ScopePermissions } from './ScopePermissions';

const keyOf = (s: Pick<ReviewedScope, 'type' | 'resource_id'>) => permissionBoundsKey(s.type, s.resource_id);
export type AccessDraft = { scopes: ReviewedScope[]; comment: string };
type AccessStepsProps = {
  onBack: (values: AccessDraft) => void;
} & (
  | { step: 3 | 4; draft: AccessDraft; onContinue: (values: AccessDraft) => void }
  | { step?: never; onSend: (input: AccessRequest) => Promise<void> }
);

/**
 * The registration wizard and the one-page request dialog share the same scope editor.
 */
export default function AccessSteps(props: AccessStepsProps) {
  const isRegistration = props.step !== undefined;
  const showPermissions = props.step !== 3;
  const showSearch = props.step !== 4;
  const [search, setSearch] = useState('');
  const form = useAppForm({
    defaultValues: { ...(props.step ? props.draft : { comment: '', scopes: [] as ReviewedScope[] }), search: '' },
    onSubmit: async ({ value }) => {
      const request = zAccessRequest.safeParse(value);
      if (props.step) {
        if (props.step === 3 || request.success) {
          props.onContinue({ comment: value.comment, scopes: value.scopes });
        }
      } else if (request.success) {
        await props.onSend(request.data);
      }
    },
  });
  const { scopes, comment, search: term } = useStore(form.store, (state) => state.values);
  useDebouncedEffect(() => setSearch(term.trim()), [term], 300);
  const results = trpc.permissions.access.search.useQuery(search, { enabled: showSearch && search.length >= 2 });
  const canContinue = !showPermissions || zAccessRequest.safeParse({ comment, scopes }).success;
  return (
    <Form form={form} className="space-y-5">
      {showSearch && (
        <>
          {isRegistration && (
            <p>Indiquez le territoire ou les réseaux de chaleur sur lesquels vous souhaitez suivre et/ou gérer les demandes.</p>
          )}
          <div className="relative">
            <form.AppField name="search">
              {(field) => (
                <field.TextField
                  label={isRegistration ? 'Rechercher un territoire et/ou des réseaux de chaleur' : 'Rechercher un réseau ou un territoire'}
                  hideOptionalLabel={isRegistration}
                  className={isRegistration ? 'mb-0 [&_label]:text-lg [&_input]:pr-12' : undefined}
                  nativeInputProps={{
                    autoComplete: 'off',
                    maxLength: 100,
                    onKeyDown: (event) => {
                      if (event.key === 'Enter') {
                        setSearch(term.trim());
                        event.preventDefault();
                      }
                    },
                    placeholder: 'Nom, code postal ou identifiant SNCU',
                  }}
                />
              )}
            </form.AppField>
            {isRegistration && (
              <Button
                className="absolute right-0 bottom-0"
                type="button"
                title="Rechercher"
                iconId="fr-icon-search-line"
                onClick={(event) => {
                  if (term.trim().length < 2) {
                    event.currentTarget.form?.querySelector<HTMLInputElement>('input[name="search"]')?.focus();
                  } else if (term.trim() === search) {
                    void results.refetch();
                  } else {
                    setSearch(term.trim());
                  }
                }}
              />
            )}
          </div>
          {term.trim().length >= 2 && (
            <div className="max-h-64 overflow-auto border border-gray-200" aria-live="polite">
              {isRegistration && (
                <div className="bg-(--background-alt-grey) border-b border-(--border-plain-grey) px-4 py-3 text-sm font-bold uppercase wrap-anywhere">
                  Résultats pour «&nbsp;{term.trim()}&nbsp;»
                </div>
              )}
              {results.isError
                ? 'Recherche indisponible. Réessayez.'
                : results.isFetching || term.trim() !== search
                  ? 'Recherche…'
                  : !results.data?.length
                    ? 'Aucun résultat'
                    : results.data.map((s) => {
                        const added = scopes.some((scope) => keyOf(scope) === keyOf(s));
                        return (
                          <div
                            key={keyOf(s)}
                            className="flex items-center justify-between gap-3 p-3 border-b border-gray-200 wrap-anywhere"
                          >
                            <div>
                              <strong>{s.label}</strong>
                              <div className="text-sm text-faded">
                                {permissionTypeLabels[s.type]} · {s.resource_id}
                              </div>
                            </div>
                            {isRegistration && added ? (
                              <span className="bg-(--background-contrast-success) text-(--text-default-success) px-4 py-2">Ajouté</span>
                            ) : (
                              <Button
                                type="button"
                                priority="secondary"
                                size={isRegistration ? 'medium' : 'small'}
                                disabled={scopes.length >= MAX_PERMISSIONS_PER_USER || added}
                                onClick={() => {
                                  const sameGroup = scopes.find((scope) => isNetwork(scope.type) === isNetwork(s.type));
                                  form.pushFieldValue('scopes', {
                                    ...s,
                                    rcu_access: sameGroup?.rcu_access ?? 'read',
                                    renewable_access: sameGroup?.renewable_access ?? 'none',
                                  });
                                  if (!isRegistration) {
                                    form.setFieldValue('search', '');
                                  }
                                }}
                              >
                                Ajouter
                              </Button>
                            )}
                          </div>
                        );
                      })}
            </div>
          )}
          {scopes.length > 0 && (
            <div>
              {isRegistration && <h3 className="text-lg font-normal mb-2">Périmètre demandé ({scopes.length})</h3>}
              <div className="flex flex-wrap gap-2">
                {scopes.map((s, i) => (
                  <button
                    type="button"
                    className={cx(
                      'fr-tag fr-tag--dismiss',
                      isRegistration && 'bg-(--background-contrast-blue-france) text-(--text-action-high-blue-france)'
                    )}
                    aria-label={`Retirer ${s.label}`}
                    key={keyOf(s)}
                    onClick={() => form.removeFieldValue('scopes', i)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {showPermissions && (
        <ScopePermissions
          scopes={scopes}
          isRegistration={isRegistration}
          onChange={(next) => form.setFieldValue('scopes', next)}
          onBack={(next) => props.onBack({ comment, scopes: next })}
        />
      )}
      {showPermissions && scopes.length > 0 && !canContinue && (
        <p role="alert" className="fr-error-text">
          Sélectionnez au moins une permission par groupe.
        </p>
      )}
      <form.AppField name="comment">
        {(field) => (
          <field.TextareaField
            label="Précisions pour l’équipe (optionnel)"
            hideOptionalLabel
            hintText="Votre fonction, le lien entre votre structure et ce périmètre..."
            nativeTextAreaProps={{ maxLength: 1000, rows: 3 }}
          />
        )}
      </form.AppField>
      <div className={cx('flex flex-wrap gap-2.5', isRegistration ? 'justify-end' : 'justify-between')}>
        <Button
          type="button"
          priority="secondary"
          size={isRegistration ? 'large' : 'medium'}
          onClick={() => props.onBack({ comment, scopes })}
        >
          {isRegistration ? 'Étape précédente' : 'Annuler'}
        </Button>
        <form.SubmitButton size={isRegistration ? 'large' : 'medium'} disabled={!canContinue}>
          {!isRegistration ? 'Envoyer ma demande' : !scopes.length ? 'Continuer sans accès' : 'Continuer'}
        </form.SubmitButton>
      </div>
    </Form>
  );
}
