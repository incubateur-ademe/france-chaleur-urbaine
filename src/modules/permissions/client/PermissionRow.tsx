import { ToggleSwitch } from '@codegouvfr/react-dsfr/ToggleSwitch';
import { useState } from 'react';

import ContributionForm from '@/components/ContributionForm/ContributionForm';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import { useAuthentication } from '@/modules/auth/client/hooks';
import type { NetworkType } from '@/modules/reseaux/constants';
import trpc, { type RouterOutput } from '@/modules/trpc/client';

import { accessLabels, getEffectiveRcuAccess } from '../access';
import { getTerritoryRestrictionLabels } from '../constants';
import { permissionBoundsKey, territoryPermissionResourceTypes } from '../types';
import { NetworkNotes } from './NetworkNotes';
import PermissionsMap from './PermissionsMap';
import ReferralForm from './ReferralForm';

type Row = RouterOutput['permissions']['perimeter'][number];
type Target = { type: NetworkType; resource_id: string };

export const grid = 'grid grid-cols-1 gap-2 lg:grid-cols-[1.25fr_1.32fr_1.1fr_1.4fr_8rem_5.5rem] items-center px-3 lg:px-5 py-3';
function Badges({ row }: { row: Row }) {
  const n = row.network;
  if (!n) {
    return <span className="text-sm">{row.type === 'organization' ? 'Organisation' : `Vue sur le territoire ${row.label}`}</span>;
  }
  return (
    <div className="flex flex-wrap gap-1 text-xs font-bold uppercase [&>span]:rounded-sm [&>span]:px-2 [&>span]:py-0.5">
      {row.type === 'reseau_de_chaleur' ? (
        <span className="bg-[#91e54f] text-[#234716]">Existant</span>
      ) : (
        <span className="bg-[#fee7fc]">En construction</span>
      )}
      {n.sncu && (
        <span className="bg-[#f5f5fe]" title="Identifiant SNCU">
          {n.sncu}
        </span>
      )}
      {n.has_PDP && <span className="bg-[#ffca00]">PDP</span>}
    </div>
  );
}

function Contacts({ emails }: { emails: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {emails.map((email, index) => (
        <span key={email + index} className="rounded-full bg-[#e3e3fd] text-[#000091] text-xs px-2 py-1 wrap-anywhere">
          {email}
        </span>
      ))}
    </div>
  );
}

export default function PermissionRow({
  row,
  done,
  expanded,
  toggle,
}: {
  row: Row;
  done: () => void;
  expanded: boolean;
  toggle: () => void;
}) {
  const { hasRole, session } = useAuthentication();
  const [action, setAction] = useState<'trace' | 'refer' | 'remove' | 'opening'>();
  const utils = trpc.useUtils();
  const remove = trpc.permissions.access.withdraw.useMutation({
    onSuccess: async () => {
      setAction(undefined);
      await Promise.all([
        utils.permissions.perimeter.invalidate(),
        utils.permissions.mine.invalidate(),
        utils.permissions.mineWithLabels.invalidate(),
        utils.permissions.myMapData.invalidate(),
        utils.demands.dashboard.invalidate(),
        utils.demands.gestionnaire.list.invalidate(),
        utils.users.getProfile.invalidate(),
      ]);
    },
  });
  const opening = trpc.permissions.access.proposeOpening.useMutation({ onSuccess: done });
  const n = row.network;
  const target: Target | undefined =
    n?.writable && (row.type === 'reseau_de_chaleur' || row.type === 'reseau_en_construction')
      ? { resource_id: row.resource_id, type: row.type }
      : undefined;
  const whole = target && !row.territory_codes;
  const territory = territoryPermissionResourceTypes.find((type) => type === row.type);
  const referralTarget = whole
    ? target
    : territory && session?.user && getEffectiveRcuAccess(session.user.role, row) === 'write'
      ? { resource_id: row.resource_id, type: territory }
      : undefined;
  const notes = target && !session?.anonymize && (hasRole('gestionnaire') || hasRole('admin'));
  const label = n?.ouvert_aux_raccordements ? 'Fermer aux raccordements' : 'Ouvrir aux raccordements';
  const titles = { opening: label, remove: 'Supprimer mon accès', trace: 'Envoyer un tracé de réseau' };
  const name = n?.nom_reseau ?? row.label;
  const trace = target && (
    <Button size="small" priority="secondary" iconId="fr-icon-upload-line" onClick={() => setAction('trace')}>
      Ajouter un tracé
    </Button>
  );
  const rights = (
    <div className="text-sm">
      {row.rcu_access && <div>Raccordement · {accessLabels[row.rcu_access]}</div>}
      {row.renewable_access && row.renewable_access !== 'none' && <div>Chaleur renouvelable · {accessLabels[row.renewable_access]}</div>}
      {getTerritoryRestrictionLabels(row)?.join(', ')}
    </div>
  );
  const showSide = notes || whole || !!n?.emails.length;
  const networkMap = <PermissionsMap permissionKey={permissionBoundsKey(row.type, row.resource_id)} />;
  return (
    <>
      <div
        className={`${grid} relative isolate border-b border-[#929292] hover:bg-(--background-alt-grey) [&_button:not([aria-expanded])]:relative [&_button:not([aria-expanded])]:z-10`}
      >
        <button
          type="button"
          className="static! text-left wrap-anywhere after:absolute after:inset-0 after:cursor-pointer after:content-['']"
          aria-expanded={expanded}
          onClick={toggle}
        >
          <strong>{name}</strong>
          <span className="block text-sm">
            {n ? [n.communes?.join(', '), n.gestionnaire].filter(Boolean).join(' · ') : getTerritoryRestrictionLabels(row)?.join(', ')}
          </span>
        </button>
        <Badges row={row} />
        <div className="empty:hidden lg:empty:block">{trace}</div>
        <div>
          {n?.emails.length ? (
            <>
              <Contacts emails={n.emails.slice(0, 2)} />
              {n.emails.length > 2 && !expanded && (
                <button type="button" className="fr-tag mt-1" onClick={toggle}>
                  +{n.emails.length - 2}
                </button>
              )}
            </>
          ) : (
            rights
          )}
        </div>
        <div className="empty:hidden lg:empty:block">
          {referralTarget && (
            <Button size="small" priority="secondary" iconId="fr-icon-user-add-line" onClick={() => setAction('refer')}>
              Référent
            </Button>
          )}
        </div>
        {target && (
          <Button
            className="text-red-700! lg:justify-self-center"
            priority="tertiary"
            size="small"
            title="Supprimer mon accès"
            iconId="fr-icon-delete-line"
            onClick={() => setAction('remove')}
          />
        )}
      </div>
      {expanded && (
        <div className="border-l-4 border-[#000091] bg-[#f5f5fe] p-2 sm:p-4 lg:py-6">
          <div className={showSide ? 'grid gap-6 lg:grid-cols-[1.83fr_1fr]' : ''}>
            <section className="bg-white border border-(--border-default-grey) min-w-0 p-3 sm:px-6 sm:py-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border-default-grey) pb-2 mb-4">
                <h3 className="mb-0! text-lg!">{name}</h3>
                {n && <Badges row={row} />}
              </div>
              {n ? (
                <>
                  {whole ? (
                    <ToggleSwitch
                      labelPosition="left"
                      label="Réseau ouvert aux raccordements"
                      showCheckedHint={false}
                      checked={!!n.ouvert_aux_raccordements}
                      onChange={() => setAction('opening')}
                      helperText="Autoriser ou fermer les demandes de raccordement"
                    />
                  ) : (
                    <p>{n.ouvert_aux_raccordements ? 'Ouvert' : 'Fermé'} aux raccordements</p>
                  )}
                  {row.territory_codes && rights}
                  <div className="my-4 pt-4 border-t border-(--border-default-grey) flex flex-wrap justify-between gap-2">
                    <span>{n.has_trace ? 'Tracé du réseau disponible sur la carte' : 'Aucun tracé disponible'}</span>
                    {trace}
                  </div>
                  {networkMap}
                </>
              ) : (
                <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
                  <div className="min-w-0">{networkMap}</div>
                  {rights}
                </div>
              )}
            </section>
            {showSide && n && (
              <aside className="bg-white border border-(--border-default-grey) min-w-0">
                {notes && <NetworkNotes target={target} />}
                <div className="p-4 space-y-4">
                  {n.emails.length > 0 && (
                    <details open>
                      <summary className="cursor-pointer text-sm mb-3">
                        {n.emails.length === 1 ? '1 personne a accès' : `${n.emails.length} personnes ont accès`}
                      </summary>
                      <Contacts emails={n.emails} />
                    </details>
                  )}
                  {whole && (
                    <Button
                      className="w-full justify-center!"
                      priority="secondary"
                      iconId="fr-icon-user-add-line"
                      onClick={() => setAction('refer')}
                    >
                      Ajouter un référent
                    </Button>
                  )}
                </div>
              </aside>
            )}
          </div>
          <button
            type="button"
            onClick={toggle}
            className="fr-icon-arrow-up-line fr-icon--sm mt-3 underline underline-offset-4 text-[#000091]"
          >
            Replier le {n ? 'réseau' : 'périmètre'}
          </button>
        </div>
      )}
      {action === 'refer' && referralTarget && (
        <ReferralForm
          target={referralTarget}
          scopeName={name}
          onClose={() => setAction(undefined)}
          done={() => {
            setAction(undefined);
            done();
          }}
        />
      )}
      {action && action !== 'refer' && target && n && (
        <Dialog open onOpenChange={() => setAction(undefined)} title={titles[action]} size={action === 'trace' ? 'lg' : 'md'}>
          <p className="font-bold">{row.label}</p>
          {action === 'remove' && (
            <>
              <p>Vous ne recevrez plus les demandes de ce réseau.</p>
              {n.last && (
                <p role="alert" className="fr-alert fr-alert--warning mb-4">
                  Après ce retrait, tout ou partie de votre périmètre risque de ne plus avoir de gestionnaire pour répondre aux demandes.
                </p>
              )}
              <Button disabled={remove.isPending} onClick={() => remove.mutate(target)}>
                Confirmer la suppression
              </Button>
            </>
          )}
          {action === 'opening' && (
            <>
              <p>Cette proposition sera examinée par France Chaleur Urbaine avant publication.</p>
              <Button
                disabled={opening.isPending}
                onClick={() => opening.mutate({ ...target, open: !n.ouvert_aux_raccordements }, { onSuccess: () => setAction(undefined) })}
              >
                Envoyer la proposition
              </Button>
            </>
          )}
          {action === 'trace' && (
            <ContributionForm
              target={{
                construction: row.type === 'reseau_en_construction',
                network: { ...n, identifiant_reseau: n.sncu ?? '', is_classe: !!n.is_classe, localisation: n.communes?.join(', ') ?? null },
                open: n.ouvert_aux_raccordements,
              }}
            />
          )}
        </Dialog>
      )}
    </>
  );
}
