import type { ReactNode } from 'react';

import Button from '@/components/ui/Button';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { BuildingContact } from './DemandBuildingContact';
import { InternalHistory } from './DemandHistory';
import { DemandMap } from './DemandMap';
import DemandStatusBadge from './DemandStatusBadge';
import type { ManagerDemand } from './demand-list';
export type DemandActions = {
  network: (d: ManagerDemand) => ReactNode;
  status: (d: ManagerDemand) => ReactNode;
  contact: (d: ManagerDemand) => void;
};
export const canAct = (d: ManagerDemand) => d.is_responsible && !d.lock_reason;
export default function DemandRow({
  d,
  open,
  toggle,
  showActions,
  network,
  status,
  contact,
}: DemandActions & { d: ManagerDemand; open: boolean; toggle: () => void; showActions: boolean }) {
  const editable = canAct(d);
  return (
    <article className="border-b border-gray-200">
      <div className="flex flex-wrap lg:flex-nowrap items-center p-4 gap-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className="grow min-w-0 text-left grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-11 items-center gap-3 text-sm"
        >
          <span className="lg:col-span-3 wrap-break-word">
            <strong className="text-blue-900">
              <span className={open ? 'fr-icon-arrow-up-s-line' : 'fr-icon-arrow-down-s-line'} aria-hidden /> {d.Prénom} {d.Nom}
            </strong>
            <br />
            {d.Mail}
          </span>
          <span className="lg:col-span-3">
            {d.Adresse}
            <br />
            {d.Structure}
          </span>
          <span className="lg:col-span-2">{d.network_name ?? 'Non affectée'}</span>
          <span>{new Date(d.created_at).toLocaleDateString('fr-FR')}</span>
          <span className="lg:col-span-2">
            {!d.validated ? (
              <span className="fr-badge">À valider</span>
            ) : (
              <DemandStatusBadge status={d.Status || DEMANDE_STATUS.TO_PROCESS} />
            )}
          </span>
        </button>
        {showActions && (
          <div className="lg:w-24">
            {d.validated && editable ? (
              <Button size="small" priority="secondary" onClick={() => contact(d)}>
                Contacter
              </Button>
            ) : null}
          </div>
        )}
      </div>
      {open && (
        <div className="grid lg:grid-cols-3 gap-6 bg-(--background-alt-blue-france) p-5 border-l-4 border-blue-900">
          <div className={editable ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <h3 className="fr-h5">{d.Adresse}</h3>
            <p>{[[d.Prénom, d.Nom].filter(Boolean).join(' '), d.Mail, d.Téléphone].filter(Boolean).join(' · ')}</p>
            <p>
              {[d.Structure, d['Type de chauffage'], d['Mode de chauffage'], d.Logement && `${d.Logement} logements`]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {d.comment_user && <p className="whitespace-pre-wrap">{d.comment_user}</p>}
            <p>
              Syndic de copropriété · {d.Syndic || 'Non renseigné'}
              <br />
              SIRET · {d.SIRET || 'Non renseigné'}
            </p>
            {editable && <BuildingContact demand={d} />}
            <DemandMap demand={d} />
            <Button size="small" priority="tertiary no outline" onClick={toggle}>
              Replier la demande
            </Button>
          </div>
          {editable && (
            <aside className="space-y-4 min-w-0">
              <h3 className="fr-h6">Réseau affecté</h3>
              {network(d)}
              {d.validated && (
                <>
                  <strong>Où en êtes-vous de la demande ?</strong>
                  {status(d)}
                  {d.comment_gestionnaire && <p>{d.comment_gestionnaire}</p>}
                  <InternalHistory demandId={d.id} />
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </article>
  );
}
