import { useQueryState } from 'nuqs';
import { type ReactNode, useMemo, useState } from 'react';

import Button from '@/components/ui/Button';
import Image from '@/components/ui/Image';
import type { NetworkType } from '@/modules/reseaux/constants';
import cx from '@/utils/cx';

import { demandStatuses } from '../constants';
import AdminDemandRow from './AdminDemandRow';
import { adminQueues, duplicateIds, inQueue, statusLabel } from './admin-demand-list';
import { DemandExport } from './DemandExport';
import type { AdminDemand } from './demand-list';

export type AdminActions = {
  status: (d: AdminDemand) => ReactNode;
  contact: (d: AdminDemand) => void;
  validate: (id: string) => Promise<void>;
  changeNetwork: (id: string, networkId: number | null, type: NetworkType | null) => Promise<void>;
};

const pageSize = 25;
const columns = 'lg:grid-cols-[48px_minmax(0,234fr)_minmax(0,293fr)_minmax(0,214fr)_115px_139px_197px]';
const expandedColumns = 'lg:grid-cols-[48px_minmax(0,191fr)_minmax(0,277fr)_minmax(0,231fr)_123px_139px_231px]';

export default function AdminConnectionWorkspace({
  demands,
  loading,
  showAdvanced,
  ...actions
}: AdminActions & {
  demands: AdminDemand[];
  loading: boolean;
  showAdvanced: () => void;
}) {
  const [active, setActive] = useQueryState('vue', { defaultValue: 'a-valider' });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [network, setNetwork] = useState('');
  const [ascending, setAscending] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [limit, setLimit] = useState(pageSize);
  const queue = adminQueues.some((q) => q.key === active) ? active : 'all';
  const duplicates = useMemo(() => duplicateIds(demands), [demands]);
  const networks = useMemo(
    () => Array.from(new Set(demands.map((d) => d.network_name || 'Non affecté'))).sort((a, b) => a.localeCompare(b, 'fr')),
    [demands]
  );
  const counts = useMemo(() => adminQueues.map((q) => demands.filter((d) => inQueue(d, q.key)).length), [demands]);
  const query = search.trim().toLowerCase();
  const visible = useMemo(
    () =>
      demands
        .filter(
          (d) =>
            inQueue(d, queue) &&
            (!network || (d.network_name || 'Non affecté') === network) &&
            (!status || statusLabel(d) === status) &&
            (!query ||
              [d.Prénom, d.Nom, d.Mail, d.Adresse, d.network_name, d.id, d['N° de dossier']].join(' ').toLowerCase().includes(query))
        )
        .sort((a, b) => (ascending ? 1 : -1) * (+new Date(a.created_at) - +new Date(b.created_at))),
    [demands, queue, network, status, query, ascending]
  );
  const rows = visible.slice(0, limit);
  const layout = rows.some((d) => d.id === selected) ? expandedColumns : columns;
  const reset = () => {
    setLimit(pageSize);
    setSelected(undefined);
  };
  const clear = () => {
    reset();
    setSearch('');
    setStatus('');
    setNetwork('');
  };
  const filterControl = (label: string, value: string, options: string[], setValue: (value: string) => void) => (
    <label
      className={cx('relative flex items-center gap-2 xl:gap-4 cursor-pointer', value && 'text-(--text-action-high-blue-france) underline')}
    >
      {label}
      <Image src="/icons/demands/filter.svg" alt="" width={16} height={16} />
      <select
        aria-label={`Filtrer par ${label.toLowerCase()}`}
        className="absolute inset-0 w-full opacity-0 cursor-pointer"
        value={value}
        onChange={(e) => {
          reset();
          setValue(e.target.value);
        }}
      >
        <option value="">Tous</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="bg-(--background-alt-grey) min-h-screen">
      <div className="max-w-[80.5rem] mx-auto px-4 sm:px-6 pt-12 pb-20">
        <div className="flex flex-wrap justify-between items-center gap-2 mb-6">
          <h1 className="text-[32px] leading-10 mb-0">Demandes d’accompagnement</h1>
          <Button priority="tertiary no outline" size="small" onClick={showAdvanced}>
            Tableau détaillé et carte
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1.413fr_1fr_1fr_1fr] mb-6">
          {adminQueues.map(({ key, label, subtitle }, i) => {
            const current = queue === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={current}
                className={cx(
                  'text-left px-3 py-2 min-h-[94px] border bg-(--background-default-grey) hover:bg-(--background-alt-blue-france) flex flex-col justify-center',
                  current
                    ? 'border-(--border-action-high-blue-france) shadow-[inset_0_-4px_var(--border-action-high-blue-france)] text-(--text-action-high-blue-france)'
                    : 'border-(--border-default-grey)',
                  key === 'all' && 'text-(--text-action-high-blue-france)'
                )}
                onClick={() => {
                  clear();
                  void setActive(key);
                }}
              >
                <strong className="flex items-center gap-2 text-2xl leading-7">
                  {loading ? '…' : counts[i].toLocaleString('fr-FR')}
                  {i < 2 && counts[i] > 0 && <span aria-hidden className="fr-icon-warning-fill text-[#fc0]" />}
                </strong>
                <span className="font-medium leading-6">{label}</span>
                <span className={cx('text-sm leading-6 tracking-[-0.015em]', !current && key !== 'all' && 'text-(--text-mention-grey)')}>
                  {subtitle}
                </span>
              </button>
            );
          })}
        </div>
        <section aria-label="Liste des demandes" className="bg-(--background-default-grey)">
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr] lg:grid-cols-[minmax(0,1fr)_288px_auto] items-end px-4 pt-6 pb-6">
            <label className="block min-w-0">
              Rechercher
              <span className="mt-2 flex relative">
                <input
                  type="search"
                  className="fr-input pr-12! placeholder:italic shadow-[inset_0_-2px_var(--border-action-high-blue-france)]!"
                  placeholder="Nom, adresse, n° de demande…"
                  value={search}
                  onChange={(e) => {
                    reset();
                    setSearch(e.target.value);
                  }}
                />
                <span className="absolute inset-y-0 right-0 w-10 flex items-center justify-center bg-(--background-action-high-blue-france) rounded-tr pointer-events-none">
                  <Image alt="" src="/icons/demands/search.svg" width={24} height={24} />
                </span>
              </span>
            </label>
            <label>
              Statut
              <select
                className="fr-select mt-2"
                value={status}
                onChange={(e) => {
                  reset();
                  setStatus(e.target.value);
                }}
              >
                <option value="">Tous les statuts</option>
                {demandStatuses.map((s) => (
                  <option key={s.label}>{s.label}</option>
                ))}
              </select>
            </label>
            <DemandExport visible={visible} admin />
          </div>
          {network && (
            <Button
              className="ml-4"
              size="small"
              priority="tertiary"
              onClick={() => {
                reset();
                setNetwork('');
              }}
            >
              Réseau : {network} ×
            </Button>
          )}
          <div
            className={cx(
              'grid grid-cols-2 lg:items-center min-h-16 border-b border-(--border-plain-grey) text-sm font-bold uppercase [&>*]:px-4 [&_label:focus-within]:outline-2 [&_label:focus-within]:outline-blue-600',
              layout
            )}
          >
            <span className="hidden lg:block" />
            <span className="hidden lg:block">Usager</span>
            <span className="hidden lg:block">Bâtiment</span>
            {filterControl('Réseau affecté', network, networks, setNetwork)}
            <button
              type="button"
              aria-label={ascending ? 'Trier par date décroissante' : 'Trier par date croissante'}
              className="flex gap-4 items-center uppercase font-bold"
              onClick={() => {
                reset();
                setAscending(!ascending);
              }}
            >
              Date <Image src="/icons/demands/sort.svg" alt="" width={16} height={16} />
            </button>
            <div className="hidden lg:block">
              {filterControl(
                'Statut',
                status,
                demandStatuses.map((s) => s.label),
                setStatus
              )}
            </div>
            <span className="text-center hidden lg:block">Action</span>
          </div>
          {loading ? (
            <p className="p-6">Chargement…</p>
          ) : !rows.length ? (
            <div className="text-center p-8">
              <p>
                {query || network || status ? 'Aucune demande ne correspond à votre recherche.' : 'Aucune demande dans cette rubrique.'}
              </p>
              {query || network || status ? (
                <Button priority="secondary" onClick={clear}>
                  Réinitialiser les filtres
                </Button>
              ) : (
                queue !== 'all' && (
                  <Button
                    priority="secondary"
                    onClick={() => {
                      clear();
                      void setActive('all');
                    }}
                  >
                    Voir toutes les demandes
                  </Button>
                )
              )}
            </div>
          ) : (
            rows.map((d) => (
              <AdminDemandRow
                key={d.id}
                demand={d}
                layout={layout}
                duplicate={duplicates.has(d.id)}
                open={selected === d.id}
                toggle={() => setSelected(selected === d.id ? undefined : d.id)}
                {...actions}
              />
            ))
          )}
          {limit < visible.length && (
            <Button className="m-4" priority="secondary" onClick={() => setLimit(limit + pageSize)}>
              Afficher les demandes suivantes
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}
