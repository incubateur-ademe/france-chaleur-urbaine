import { useState } from 'react';
import { z } from 'zod';

import Loader from '@/components/ui/Loader';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import { type NetworkType, networkTypes } from '@/modules/reseaux/constants';
import trpc from '@/modules/trpc/client';

import { permissionBoundsKey } from '../types';
import PermissionAutocomplete from './PermissionAutocomplete';

type Target = { type: NetworkType; resource_id: string };
const schema = z.object({ body: z.string().trim().min(1, 'Saisissez une note.').max(250) });

export function NetworkNotes({ target }: { target: Target }) {
  const notes = trpc.permissions.access.notes.list.useQuery(target, { gcTime: 0, staleTime: 0 });
  const add = trpc.permissions.access.notes.add.useMutation();
  const form = useAppForm({
    ...schemaValidation(schema),
    defaultValues: { body: '' },
    onSubmit: async ({ value }) => {
      await add.mutateAsync({ ...target, ...value });
      form.reset();
      await notes.refetch();
    },
  });
  if (notes.isError) {
    return <p role="alert">Impossible de charger les notes du réseau.</p>;
  }
  if (notes.isLoading) {
    return <Loader />;
  }
  return (
    <>
      <Form form={form} className="p-4 bg-(--background-alt-grey) border-b border-(--border-default-grey)">
        <form.AppField name="body">
          {(field) => (
            <>
              <label className="inline-block bg-[#000091] text-white rounded-full px-3 py-1 mb-4" htmlFor={field.name}>
                Note
              </label>
              <textarea
                id={field.name}
                className="fr-input placeholder:italic"
                rows={3}
                maxLength={250}
                placeholder="Ajouter une note visible par votre équipe"
                aria-describedby="note-audience"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
              />
              <p id="note-audience" className="text-xs! mt-2! mb-0!">
                Visible par les gestionnaires ayant le droit de répondre sur tout ou partie du réseau et par les administrateurs.
              </p>
              <div className="flex flex-wrap gap-2 justify-between items-center mt-4">
                <span className="text-xs">{field.state.value.length}/250</span>
                <form.SubmitButton priority="secondary" disabled={!field.state.value.trim()}>
                  Ajouter un commentaire
                </form.SubmitButton>
              </div>
            </>
          )}
        </form.AppField>
      </Form>
      {notes.data?.map((note) => (
        <article key={note.id} className="m-4 pl-4 border-l-2 border-[#ececfe] wrap-anywhere">
          <strong>Commentaire ajouté</strong>
          <p className="my-1! whitespace-pre-wrap">{note.body}</p>
          <small>
            {[note.first_name, note.last_name].filter(Boolean).join(' ') || 'Compte supprimé'} ·{' '}
            {new Date(note.created_at).toLocaleDateString('fr-FR', { dateStyle: 'long' })}
          </small>
        </article>
      ))}
    </>
  );
}

export function AdminNetworkNotes() {
  const [target, setTarget] = useState<Target>();
  const labels = trpc.permissions.resolveLabels.useQuery(target ? [target] : [], { enabled: !!target });
  return (
    <section className="max-w-xl space-y-4">
      <h2 className="text-xl!">Notes partagées par réseau</h2>
      <PermissionAutocomplete
        availableTypes={networkTypes}
        onAdd={({ type, resource_id }) => {
          if (type === 'reseau_de_chaleur' || type === 'reseau_en_construction') {
            setTarget({ resource_id, type });
          }
        }}
      />
      {target && labels.data?.[0] && (
        <div key={permissionBoundsKey(target.type, target.resource_id)}>
          <h3 className="text-lg!">{labels.data[0].label}</h3>
          <NetworkNotes target={target} />
        </div>
      )}
    </section>
  );
}
