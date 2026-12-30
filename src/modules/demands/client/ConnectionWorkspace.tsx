import { useQueryState } from 'nuqs';
import { useState } from 'react';

import Button from '@/components/ui/Button';

import { demandStatuses } from '../constants';
import { groupOf } from '../groups';
import { DemandExport } from './DemandExport';
import DemandRow, { canAct, type DemandActions } from './DemandRow';
import type { ManagerDemand, Row } from './demand-list';

const filters = {
  'a-traiter': 'À traiter',
  all: 'Toutes les demandes',
  cloturees: 'Clôturées',
  'en-cours': 'En cours',
};
const matches = (d: Row, key: string) => key === 'all' || (d.validated && groupOf(d.Status) === key);
const pageSize = 25;
export default function ConnectionWorkspace({
  demands,
  loading,
  network,
  status,
  contact,
}: DemandActions & { demands: ManagerDemand[]; loading: boolean }) {
  const [active, setActive] = useQueryState('vue', { defaultValue: 'a-traiter' });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string>();
  const [limit, setLimit] = useState(pageSize);
  const tabs = ['a-traiter', 'en-cours', 'cloturees', 'all'] as const;
  const group = tabs.some((k) => k === active) ? active : 'all';

  const showActions = demands.some(canAct);
  const query = search.trim().toLocaleLowerCase('fr');
  const visible = demands.filter(
    (d) =>
      matches(d, group) &&
      (!filter || d.Status === filter) &&
      (!query || [d.Prénom, d.Nom, d.Mail, d.Adresse, d.network_name].join(' ').toLocaleLowerCase('fr').includes(query))
  );
  const clear = () => {
    setSearch('');
    setFilter('');
    setLimit(pageSize);
    setSelected(undefined);
  };
  return (
    <main className="fr-container py-6">
      <h1 className="fr-h3">Gestion des demandes de raccordement</h1>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-5">
        {tabs.map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={group === key}
            className="text-left p-4 bg-(--background-alt-blue-france) text-(--text-title-blue-france) border-b-4 border-transparent aria-pressed:border-current hover:bg-(--background-alt-blue-france-hover)"
            onClick={() => {
              clear();
              void setActive(key);
            }}
          >
            <strong className="block text-2xl">{loading ? '…' : demands.filter((d) => matches(d, key)).length}</strong>
            {filters[key]}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-3 flex-wrap mb-5">
        <label className="grow">
          Rechercher
          <input
            className="fr-input"
            type="search"
            placeholder="Nom, adresse, email ou réseau"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(pageSize);
            }}
          />
        </label>
        <label>
          Statut
          <select
            className="fr-select"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(pageSize);
            }}
          >
            <option value="">Tous les statuts</option>
            {demandStatuses.map((s) => (
              <option key={s.label}>{s.label}</option>
            ))}
          </select>
        </label>
        <DemandExport visible={visible} />
      </div>
      {loading ? (
        <p>Chargement…</p>
      ) : !visible.length ? (
        <div className="text-center p-8 bg-gray-50">
          {query || filter ? (
            <>
              <p>Aucune demande ne correspond à votre recherche.</p>
              <Button priority="secondary" onClick={clear}>
                Réinitialiser les filtres
              </Button>
            </>
          ) : (
            <>
              <p>Aucune demande à traiter.</p>
              {group !== 'all' && (
                <Button priority="secondary" onClick={() => void setActive('all')}>
                  Voir toutes les demandes
                </Button>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="hidden lg:grid grid-cols-12 bg-gray-100 font-bold p-4 gap-3 text-sm">
            <span className="col-span-3">Usager</span>
            <span className="col-span-3">Bâtiment</span>
            <span className="col-span-2">Réseau affecté</span>
            <span>Date</span>
            <span className={showActions ? 'col-span-2' : 'col-span-3'}>Statut</span>
            {showActions && <span>Action</span>}
          </div>
          {visible.slice(0, limit).map((d) => {
            const open = selected === d.id;
            return (
              <DemandRow
                key={d.id}
                d={d}
                open={open}
                toggle={() => setSelected(open ? undefined : d.id)}
                showActions={showActions}
                network={network}
                status={status}
                contact={contact}
              />
            );
          })}
          {limit < visible.length && (
            <Button className="mt-4" priority="secondary" onClick={() => setLimit(limit + pageSize)}>
              Afficher les demandes suivantes
            </Button>
          )}
        </>
      )}
    </main>
  );
}
