import Button from '@/components/ui/Button';
import trpc from '@/modules/trpc/client';

import { ScopeDetails } from './ScopeDetails';

const kinds = { extension: 'Extension du périmètre', referral: 'Nouveau référent', registration: 'Nouveau compte' };
export default function AccessQueue({ refresh }: { refresh: () => void }) {
  const queue = trpc.permissions.access.queue.useQuery();
  const review = trpc.permissions.access.review.useMutation({
    onSettled: async () => {
      await queue.refetch();
      refresh();
    },
  });
  if (queue.isError) {
    return <p role="alert">Impossible de charger les demandes.</p>;
  }
  if (!queue.data) {
    return <p>Chargement…</p>;
  }
  if (!queue.data.length) {
    return <p>Aucune demande d’accès à traiter.</p>;
  }
  return (
    <div className="space-y-3">
      {queue.data.map((r) => (
        <details key={r.id} className="border border-gray-200">
          <summary className="flex cursor-pointer flex-wrap gap-4 items-center p-4 hover:bg-gray-50">
            <span className="fr-badge fr-badge--info">{kinds[r.kind]}</span>
            <div className="grow">
              <strong>
                {r.contact?.first_name ?? r.first_name} {r.contact?.last_name ?? r.last_name}
              </strong>
              <div>{r.contact?.email ?? r.email}</div>
            </div>
            <span>{r.structure_name}</span>
            <span>{new Date(r.created_at).toLocaleDateString('fr-FR')}</span>
            <span className="text-blue-900 font-bold">
              {r.completed_at ? 'Envoi en attente' : 'Examiner'} <span className="fr-icon-arrow-down-s-line" />
            </span>
          </summary>
          <div className="p-5 bg-gray-50">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>{r.contact ? `Suggéré par ${r.email}` : r.phone}</p>
              <Button disabled={review.isPending} onClick={() => review.mutate({ approve: true, id: r.id })}>
                {r.completed_at ? 'Renvoyer le récapitulatif' : 'Tout valider'}
              </Button>
            </div>
            {r.comment && <p className="whitespace-pre-line">{r.comment}</p>}
            {r.scopes.map((s, index) => (
              <div key={s.type + s.resource_id} className="flex flex-wrap items-center gap-3 justify-between py-4 border-t border-gray-200">
                <ScopeDetails scope={s} />
                {s.decision ? (
                  <span className="fr-badge">{s.decision === 'approved' ? 'Accepté' : 'Refusé'}</span>
                ) : (
                  <div className="flex gap-2">
                    <Button
                      disabled={review.isPending}
                      priority="secondary"
                      onClick={() => review.mutate({ approve: false, id: r.id, index })}
                    >
                      Refuser
                    </Button>
                    <Button disabled={review.isPending} onClick={() => review.mutate({ approve: true, id: r.id, index })}>
                      Valider
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
