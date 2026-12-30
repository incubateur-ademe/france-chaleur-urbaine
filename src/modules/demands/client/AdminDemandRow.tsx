import dynamic from 'next/dynamic';
import { useState } from 'react';

import { getModeDeChauffageDisplay } from '@/components/Manager/ModeDeChauffageTag';
import AsyncButton from '@/components/ui/AsyncButton';
import Button from '@/components/ui/Button';
import Image from '@/components/ui/Image';
import Link from '@/components/ui/Link';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';
import cx from '@/utils/cx';

import { getNearestNetwork } from '../constants';
import type { AdminActions } from './AdminConnectionWorkspace';
import AffectedNetworkCell from './AffectedNetworkCell';
import { statusLabel } from './admin-demand-list';
import { BuildingContact } from './DemandBuildingContact';
import { InternalHistory } from './DemandHistory';
import { DemandMap } from './DemandMap';
import DemandStatusBadge from './DemandStatusBadge';
import type { AdminDemand } from './demand-list';

const NetworkSelectorDialog = dynamic(() => import('./NetworkSelectorDialog'), { ssr: false });
const AccessDetailDialog = dynamic(() => import('./AccessDetailDialog'), { ssr: false });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris', year: 'numeric' });

function NetworkBadges({ d }: { d: AdminDemand }) {
  const nearest = getNearestNetwork(d);
  return (
    <div className="flex items-center flex-wrap gap-1 text-xs font-bold uppercase leading-5 [&>span]:rounded-sm [&>span]:px-1.5">
      {nearest &&
        (nearest.type === 'reseau_de_chaleur' ? (
          <span className="bg-[#91e54f] text-[#234716]">Existant</span>
        ) : (
          <span className="bg-[#fee7fc] text-[#855080]">{d.extension_id !== null ? 'Extension en construction' : 'En construction'}</span>
        ))}
      {d.network_sncu_id && <span className="bg-(--background-alt-blue-france) text-(--text-mention-grey)">{d.network_sncu_id}</span>}
      {d['en PDP'] === 'Oui' && <span className="bg-[#fc0] text-[#3a3a3a]">PDP</span>}
    </div>
  );
}

function Building({ d }: { d: AdminDemand }) {
  const housing = d['Gestionnaire Logement'] ?? d.Logement;
  const energy = d['Gestionnaire Conso'] ?? d.Conso;
  const heating = getModeDeChauffageDisplay({ modeDeChauffage: d['Mode de chauffage'], typeDeChauffage: d['Type de chauffage'] });
  const office = d.Structure === 'Tertiaire';
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-base leading-6 font-medium">{d.Adresse}</span>
      <div className="flex items-center flex-wrap gap-1">
        {d.Structure && (
          <span
            className={cx(
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs leading-5 font-bold',
              office ? 'bg-(--background-contrast-blue-france) text-(--text-action-high-blue-france)' : 'bg-[#e3fdeb] text-[#234716]'
            )}
          >
            <Image alt="" width={12} height={12} src={office ? '/icons/demands/office.svg' : '/icons/demands/building.svg'} />
            {d.Structure}
          </span>
        )}
        {housing ? `${housing} logement${housing > 1 ? 's' : ''}` : d['Surface en m2'] ? `${d['Surface en m2']} m²` : null}
      </div>
      <div className="flex items-center flex-wrap gap-2">
        {heating && (
          <span
            className={cx(
              'rounded-full text-xs leading-5 border px-2 py-px',
              d['Mode de chauffage'] === 'Fioul' ? 'text-[#a65f00]' : 'text-(--text-default-info)'
            )}
          >
            {heating}
          </span>
        )}
        {energy != null && <span>{energy.toLocaleString('fr-FR')} MWh / an</span>}
      </div>
    </div>
  );
}

const alertBadge =
  'inline-flex w-fit items-center gap-1 bg-[#feecc2] text-[#716043] text-xs font-bold uppercase rounded-sm px-1.5 leading-5';
const statusBadge =
  'inline-flex w-fit items-center gap-1 bg-(--background-contrast-warning) text-(--text-default-warning) font-bold uppercase rounded-sm px-1.5';

export default function AdminDemandRow({
  demand: d,
  duplicate,
  layout,
  open,
  toggle,
  validate,
  changeNetwork,
  contact,
  status,
}: AdminActions & {
  demand: AdminDemand;
  duplicate: boolean;
  layout: string;
  open: boolean;
  toggle: () => void;
}) {
  const [selector, setSelector] = useState(false);
  const [access, setAccess] = useState(false);
  const nearest = getNearestNetwork(d);
  const date = dateFormat.format(new Date(d.created_at));
  const days = Math.max(0, Math.floor((Date.now() - new Date(d.created_at).getTime()) / 86400000));
  const age = days === 0 ? 'Aujourd’hui' : `Depuis ${days} j`;
  const total = Object.values(d.access_counts).reduce((a, b) => a + Number(b), 0);
  const distance = d['Distance au réseau'];
  const actionButtons = (expanded: boolean) => (
    <div className="flex flex-col gap-2">
      {!d.validated ? (
        <AsyncButton className="w-full justify-center gap-2 min-h-12 text-lg! px-2!" onClick={() => validate(d.id)}>
          {!expanded && <Image alt="" src="/icons/demands/check.svg" width={24} height={24} />}
          {expanded ? 'Valider la demande' : 'Valider'}
          {expanded && <Image alt="" src="/icons/demands/check.svg" width={24} height={24} />}
        </AsyncButton>
      ) : (
        <Button className="w-full justify-center" onClick={() => contact(d)}>
          Contacter
        </Button>
      )}
      {(d.Structure !== 'Maison individuelle' || nearest) && (
        <Button
          className="w-full justify-center gap-2 bg-(--background-default-grey)!"
          size="small"
          priority="tertiary"
          onClick={() => setSelector(true)}
        >
          {d.Structure === 'Maison individuelle' ? 'Désaffecter' : 'Réaffecter'}{' '}
          <Image alt="" src="/icons/demands/switch.svg" width={16} height={16} />
        </Button>
      )}
    </div>
  );
  return (
    <article
      className={cx(
        'border-b border-(--border-plain-grey) text-sm leading-6',
        open && 'bg-(--background-alt-blue-france) shadow-[inset_4px_0_var(--border-action-high-blue-france)]'
      )}
    >
      <div
        className={cx(
          'relative grid grid-cols-1 sm:grid-cols-2 lg:items-center min-h-[135px] py-3 gap-y-3 pl-10 lg:pl-0 [&>div]:px-4 [&>div]:min-w-0 wrap-anywhere',
          layout
        )}
      >
        <button
          type="button"
          className="absolute left-0 top-3 lg:static flex items-center justify-center size-12 hover:bg-transparent! after:absolute after:inset-0"
          aria-label={`${open ? 'Replier' : 'Déplier'} la demande de ${d.Prénom ?? ''} ${d.Nom ?? ''} – ${d.Adresse}`}
          aria-expanded={open}
          onClick={toggle}
        >
          <Image alt="" width={16} height={16} src={open ? '/icons/demands/up.svg' : '/icons/demands/down.svg'} />
        </button>
        <div className="flex flex-col">
          <strong className="text-base text-(--text-action-high-blue-france)">
            {d.Prénom} {d.Nom}
          </strong>
          <span>{d.Établissement || d['Nom de la structure accompagnante'] || d['Structure accompagnante']}</span>
          {d.Téléphone && (
            <a className="relative w-fit text-(--text-action-high-blue-france) bg-none!" href={`tel:${d.Téléphone.replace(/\s/g, '')}`}>
              {d.Téléphone}
            </a>
          )}
          {d.Mail && (
            <button
              type="button"
              className="relative w-fit text-left underline text-(--text-action-high-blue-france) wrap-anywhere"
              onClick={() => contact(d)}
            >
              {d.Mail}
            </button>
          )}
        </div>
        <Building d={d} />
        <div className="flex flex-col gap-1">
          <NetworkBadges d={d} />
          <span className="text-base font-medium">{d.network_name || 'Non affecté'}</span>
          {distance != null && <span>Distance au réseau : {distance} m</span>}
          {d.ville_differente && (
            <span className={alertBadge}>
              <Image alt="" src="/icons/demands/city.svg" width={12} height={12} />
              Ville différente
            </span>
          )}
          {d['Attestation de non raccordement'] && <span className={alertBadge}>Attestation de non raccordement</span>}
        </div>
        <time dateTime={new Date(d.created_at).toISOString()} className="pl-4 whitespace-nowrap">
          {date}
        </time>
        <div className="flex flex-col items-start gap-1">
          {statusLabel(d) === DEMANDE_STATUS.TO_PROCESS ? (
            <span className={statusBadge}>
              <Image alt="" width={16} height={16} src="/icons/demands/warning.svg" />À traiter
            </span>
          ) : (
            <DemandStatusBadge status={statusLabel(d)} />
          )}
          {(!d.validated || statusLabel(d) === DEMANDE_STATUS.TO_PROCESS) && <span className="text-(--text-default-warning)">{age}</span>}
          {duplicate && (
            <span className={alertBadge}>
              <Image alt="" src="/icons/demands/duplicate.svg" width={12} height={12} />
              Doublon
            </span>
          )}
          {d.pending_assignment_change && <span className={alertBadge}>Réaffectation</span>}
        </div>
        <div className="relative">{actionButtons(false)}</div>
      </div>
      {open && (
        <div className="px-4 pt-6 pb-3">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.95fr)_minmax(310px,1fr)] items-start">
            <div className="space-y-6 min-w-0">
              <section className="bg-(--background-default-grey) border border-(--border-default-grey) px-4 sm:px-6 py-4">
                <div className="flex flex-wrap gap-2 justify-between items-center pb-2 mb-4 border-b border-(--border-default-grey)">
                  <h2 className="text-lg leading-7 mb-0">Identification du bâtiment</h2>
                  <span className="wrap-anywhere">
                    Demande n°{d['N° de dossier'] || d.id}, reçue le {date}
                  </span>
                </div>
                <div>
                  Syndic de copropriété : <strong>{d.Syndic || 'Non renseigné'}</strong>
                </div>
                <div>
                  SIRET : <strong>{d.SIRET || 'Non renseigné'}</strong>
                </div>
                <BuildingContact demand={d} />
                <div className="my-4 flex flex-wrap items-center gap-4">
                  <strong className="text-base">Réseau</strong>
                  <NetworkBadges d={d} />
                  {!nearest && 'Non affecté'}
                </div>
                <DemandMap demand={d} admin />
              </section>
              <section className="bg-(--background-default-grey) border border-(--border-default-grey) px-4 sm:px-6 py-4">
                <h2 className="text-lg leading-7 pb-3 mb-4 border-b border-(--border-default-grey)">Commentaire du demandeur</h2>
                <div className="whitespace-pre-wrap wrap-anywhere">{d.comment_user || 'Aucun commentaire'}</div>
              </section>
            </div>
            <aside className="bg-(--background-default-grey) border border-(--border-default-grey) min-w-0 wrap-anywhere">
              {!d.validated && (
                <div className="p-4 space-y-3 bg-(--background-contrast-warning)">
                  <span className={statusBadge}>
                    <Image alt="" width={16} height={16} src="/icons/demands/warning.svg" />
                    Action attendue
                  </span>
                  <h2 className="text-lg leading-7 mb-0">Valider la demande</h2>
                  <div className="text-(--text-default-warning)">{age}</div>
                  {actionButtons(true)}
                </div>
              )}
              <div className="p-4 space-y-4">
                {d.pending_assignment_change && <AffectedNetworkCell demand={d} isAdmin onChangeNetwork={changeNetwork} />}
                <div className="border-y border-(--border-default-grey) py-3 space-y-2">
                  <div>Où en êtes-vous du suivi de la demande ?</div>
                  {status(d)}
                </div>
                {d.comment_gestionnaire && <p className="whitespace-pre-wrap">{d.comment_gestionnaire}</p>}
                {d.comment_fcu && (
                  <p className="whitespace-pre-wrap">
                    <strong>Commentaire FCU</strong>
                    <br />
                    {d.comment_fcu}
                  </p>
                )}
                <InternalHistory demandId={d.id} admin />
                <div className="flex flex-wrap gap-3 justify-between border-t border-(--border-default-grey) pt-4">
                  <button type="button" className="inline-flex items-center gap-3" onClick={() => setAccess(true)}>
                    <Image alt="" src="/icons/demands/down.svg" width={16} height={16} />
                    {total === 1 ? '1 personne a accès' : `${total} personnes ont accès`}
                  </button>
                  <Link className="inline-flex items-center gap-2 text-(--text-action-high-blue-france)" href="/admin/users?onglet=acces">
                    Gérer mes accès
                    <Image alt="" src="/icons/demands/external.svg" width={20} height={20} />
                  </Link>
                </div>
                {access && <AccessDetailDialog demandId={d.id} open onOpenChange={setAccess} />}
              </div>
            </aside>
          </div>
          <button
            type="button"
            className="inline-flex gap-2 items-center underline mt-3 text-base text-(--text-action-high-blue-france)"
            onClick={toggle}
          >
            <Image alt="" src="/icons/demands/collapse.svg" width={16} height={16} />
            Replier la demande
          </button>
        </div>
      )}
      {selector && (
        <NetworkSelectorDialog
          open
          onOpenChange={setSelector}
          unassignOnly={d.Structure === 'Maison individuelle'}
          demandId={d.id}
          currentNetworkId={nearest?.id ?? null}
          currentNetworkType={nearest?.type ?? null}
          isAdmin
          onConfirm={async (selection) => {
            await changeNetwork(d.id, selection.networkIdFcu, selection.networkType);
            setSelector(false);
          }}
        />
      )}
    </article>
  );
}
