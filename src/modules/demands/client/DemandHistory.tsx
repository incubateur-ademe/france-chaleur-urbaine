import { useState } from 'react';
import { z } from 'zod';

import Button from '@/components/ui/Button';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import trpc from '@/modules/trpc/client';

const noteSchema = z.object({ body: z.string().trim().min(1, 'Saisissez une note.').max(250) });
export function InternalHistory({ demandId, admin = false }: { demandId: string; admin?: boolean }) {
  const notes = trpc.demands.gestionnaire.notes.list.useQuery({ demandId }, { staleTime: 0 });
  const emails = trpc.demands.gestionnaire.listEmails.useQuery({ demand_id: demandId }, { staleTime: 0 });
  const save = trpc.demands.gestionnaire.notes.save.useMutation();
  const remove = trpc.demands.gestionnaire.notes.remove.useMutation();
  const [editing, setEditing] = useState<string>();
  const form = useAppForm({
    ...schemaValidation(noteSchema),
    defaultValues: { body: '' },
    onSubmit: async ({ value, formApi }) => {
      await save.mutateAsync({ demandId, id: editing, ...value });
      setEditing(undefined);
      formApi.reset();
      await notes.refetch();
    },
  });
  return (
    <>
      <Form
        form={form}
        className={
          admin
            ? '-mx-4 px-4 py-4 bg-(--background-alt-grey) space-y-4 [&_label]:inline-block [&_label]:rounded-full [&_label]:bg-(--background-action-high-blue-france) [&_label]:text-white [&_label]:px-3 [&_label]:py-1 [&_label]:text-sm [&_textarea]:mt-4 [&_textarea]:placeholder:italic'
            : 'space-y-2'
        }
      >
        <form.AppField name="body">
          {(f) => (
            <f.TextareaField
              label={admin ? 'Note' : 'Note interne'}
              nativeTextAreaProps={{
                maxLength: 250,
                placeholder: admin ? 'Ajouter une note visible par votre équipe' : undefined,
                rows: 3,
              }}
            />
          )}
        </form.AppField>
        <div className="flex items-center justify-between">
          <form.Subscribe selector={(s) => s.values.body.length}>
            {(count) => <span className="text-sm">{count} / 250</span>}
          </form.Subscribe>
          {editing && (
            <Button
              type="button"
              priority="tertiary"
              size="small"
              onClick={() => {
                form.reset();
                setEditing(undefined);
              }}
            >
              Annuler
            </Button>
          )}
          <form.SubmitButton priority={admin ? 'secondary' : 'primary'}>
            {editing ? 'Enregistrer' : admin ? 'Ajouter au suivi' : 'Ajouter une note'}
          </form.SubmitButton>
        </div>
      </Form>
      {notes.data?.map((n) => (
        <article
          key={n.id}
          className={
            admin
              ? 'relative ml-2 pl-5 border-l border-(--border-default-grey) before:absolute before:-left-2.5 before:top-0 before:rounded-full before:size-5 before:bg-(--background-contrast-info)'
              : 'p-3 bg-white border border-gray-200'
          }
        >
          <strong className="text-sm break-all">{n.email ?? 'Compte supprimé'}</strong>
          <div className="text-xs">{new Date(n.updated_at).toLocaleString('fr-FR')}</div>
          <div className="my-2 whitespace-pre-wrap wrap-break-word">{n.body}</div>
          {n.canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="small"
                priority="tertiary"
                onClick={() => {
                  setEditing(n.id);
                  form.setFieldValue('body', n.body);
                }}
              >
                Modifier
              </Button>
              <Button
                size="small"
                priority="tertiary"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm('Supprimer cette note ?')) {
                    remove.mutate(
                      { demandId, id: n.id },
                      {
                        onSuccess: () => {
                          if (editing === n.id) {
                            form.reset();
                            setEditing(undefined);
                          }
                          void notes.refetch();
                        },
                      }
                    );
                  }
                }}
              >
                Supprimer
              </Button>
            </div>
          )}
        </article>
      ))}
      {!!emails.data?.length && (
        <section>
          <h4 className="fr-h6">Messages envoyés</h4>
          {emails.data.map((m) => (
            <details key={m.id} className="border-t border-gray-200 py-3">
              <summary className="cursor-pointer font-bold">
                {m.object} · {m.sent_at && new Date(m.sent_at).toLocaleDateString('fr-FR')}
              </summary>
              <p className="break-all">À {m.to}</p>
              <p className="whitespace-pre-line wrap-break-word">{m.body}</p>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
