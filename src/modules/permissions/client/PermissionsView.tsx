import { useState } from 'react';

import Button from '@/components/ui/Button';
import Loader from '@/components/ui/Loader';
import { useAuthentication } from '@/modules/auth/client/hooks';
import trpc from '@/modules/trpc/client';

import { permissionBoundsKey } from '../types';
import { AdminNetworkNotes } from './NetworkNotes';
import PermissionRow, { grid } from './PermissionRow';
import RequestAccess from './RequestAccess';
export default function PermissionsView() {
  const { hasRole, session } = useAuthentication();
  const [sent, setSent] = useState(false);
  const [selected, setSelected] = useState<string>();
  const query = trpc.permissions.perimeter.useQuery(undefined, { staleTime: 0 });
  const admin = hasRole('admin');
  const referrals = trpc.permissions.access.suggestedReferrals.useQuery(undefined, {
    enabled: !!hasRole('gestionnaire') || !!hasRole('collectivite') || !!hasRole('alec'),
  });
  if (query.isLoading) {
    return <Loader />;
  }
  if (query.isError) {
    return <p role="alert">Impossible de charger votre périmètre.</p>;
  }
  const rows = query.data ?? [];
  const canRespond = rows.some((p) => p.network?.writable);
  return (
    <div className="space-y-4">
      {admin && (
        <>
          <div className="flex flex-wrap gap-3">
            <Button href="/admin/reseaux">Tous les réseaux</Button>
            <Button href="/admin/users?onglet=acces">Demandes d’accès</Button>
            <Button href="/admin/modifications-reseau">Propositions de modification</Button>
          </div>
          {!session?.anonymize && <AdminNetworkNotes />}
        </>
      )}
      {(!admin || rows.length > 0) && (
        <>
          <div className="flex flex-wrap lg:flex-nowrap gap-4 justify-between items-start">
            <div className="max-w-3xl">
              <h2 className="text-xl! mb-2!">Réseaux de chaleur et territoires</h2>
              <p className="mb-0!">
                {canRespond
                  ? 'Vous recevez les demandes de raccordement des réseaux ci-dessous. Vous pouvez envoyer un tracé mis à jour et, si vous gérez tout le réseau, proposer un autre référent.'
                  : 'Consultez les réseaux et territoires auxquels vous avez accès et vos droits sur chacun.'}
              </p>
            </div>
            {!admin && (
              <div className="shrink-0 max-w-full">
                <RequestAccess />
              </div>
            )}
          </div>
          {sent && (
            <p role="status" className="fr-alert fr-alert--success">
              Votre proposition a été envoyée à l’équipe France Chaleur Urbaine.
            </p>
          )}
          {rows.length === 0 ? (
            <p>Aucun périmètre n’est encore associé à votre compte.</p>
          ) : (
            <div>
              <div className={`${grid} hidden! lg:grid! text-sm font-medium bg-(--background-alt-grey) border-b border-[#3a3a3a]`}>
                <span>Périmètre</span>
                <span>Description</span>
                <span>Tracé</span>
                <span>Accès</span>
                <span />
                <span>{canRespond ? 'Supprimer' : ''}</span>
              </div>
              {rows.map((row) => {
                const key = permissionBoundsKey(row.type, row.resource_id);
                return (
                  <PermissionRow
                    key={key}
                    row={row}
                    expanded={selected === key}
                    toggle={() => setSelected(selected === key ? undefined : key)}
                    done={() => setSent(true)}
                  />
                );
              })}
            </div>
          )}
          {hasRole('gestionnaire') && (
            <div className="flex justify-end pt-2">
              <Button href="/contribution" iconId="fr-icon-add-line">
                Ajouter un nouveau réseau
              </Button>
            </div>
          )}
          {!!referrals.data?.length && (
            <section>
              <h3 className="text-lg! mt-6! mb-3!">Référents suggérés</h3>
              {referrals.data.map((r) => (
                <div key={r.id} className="border border-(--border-default-grey) flex flex-wrap justify-between gap-2 px-4 py-2">
                  <span>
                    <strong>{r.name}</strong> pour {r.label}
                  </span>
                  <span className="fr-badge fr-badge--no-icon">
                    {r.decision === 'approved' ? 'Validé' : r.decision === 'rejected' ? 'Refusé' : 'En attente de validation'}
                  </span>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
