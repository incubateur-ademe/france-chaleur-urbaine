import type { ReactNode } from 'react';

import Icon from '@/components/ui/Icon';
import Tooltip from '@/components/ui/Tooltip';
import { NetworkUsersCell } from '@/modules/demands/client/NetworkUsersCell';
import { permissionTypeLabels } from '@/modules/permissions/constants';

import { managersTooltip, NetworkTrackingManagersCell } from './NetworkTrackingManagersCell';
import { NetworkTrackingNotesCell } from './NetworkTrackingNotesCell';
import { NetworkTrackingOrganization } from './NetworkTrackingOrganization';
import { NetworkTrackingRemindersCell } from './NetworkTrackingRemindersCell';
import type { NetworkTrackingDetail } from './types';
import { useNetworkTrackingRefresh } from './useNetworkTrackingRefresh';

const NOTES_PREVIEW_LENGTH = 600;

type NetworkTrackingFollowUpProps = {
  network: NetworkTrackingDetail['summary'];
  accounts: NetworkTrackingDetail['accounts'];
  organization: NetworkTrackingDetail['organization'];
};

/**
 * Who reaches the demands of a network and what was already done about it. On two thirds of the width, the accounts
 * with access, one box per kind of permission: the network itself (with the sector of a restricted permission), its
 * organization, then a territory it serves. Beside them the notes and the whole reminders history, editable in place
 * and usually short.
 */
export function NetworkTrackingFollowUp({ network, accounts, organization }: NetworkTrackingFollowUpProps) {
  const refresh = useNetworkTrackingRefresh();
  const { managers, territoryAccounts } = accounts;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
        <FollowUpCard title={`Accès direct au réseau (${managers.length})`} tooltip={managersTooltip}>
          <NetworkTrackingManagersCell
            network={network}
            managers={managers.map((manager) => ({
              ...manager,
              detail: manager.sector && (
                <>
                  <Icon name="ri-filter-2-fill" size="xs" className="mr-1" title="Limité à un secteur" />
                  {manager.sector.join(', ')}
                </>
              ),
            }))}
          />
        </FollowUpCard>
        {organization && (
          <FollowUpCard
            title={`Accès via organisation (${organization.users.length})`}
            tooltip="Comptes ayant une permission sur l'organisation du réseau, qui ouvre tous ses réseaux&nbsp;: ils traitent les demandes, sans être prévenus par email ni relancés."
          >
            <NetworkTrackingOrganization organization={organization} />
          </FollowUpCard>
        )}
        {territoryAccounts.length > 0 && (
          <FollowUpCard
            title={`Accès via territoire (${territoryAccounts.length})`}
            tooltip="Comptes ayant une permission sur un territoire (commune, EPCI, EPT, département, région, territoire personnalisé) qui couvre au moins une commune desservie par le réseau&nbsp;: ils consultent les demandes du réseau situées sur leur territoire, sans les traiter ni en être prévenus."
          >
            <NetworkUsersCell
              users={territoryAccounts.map((account) => ({
                ...account,
                detail: account.territories.map(({ label, type }, index) => (
                  <span key={`${type}-${label}`}>
                    {index > 0 && ', '}
                    {permissionTypeLabels[type]}&nbsp;: {label}
                  </span>
                )),
              }))}
              emptyLabel="Aucun compte"
              onEmailUnblocked={refresh}
            />
          </FollowUpCard>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <FollowUpCard title="Notes">
          <NetworkTrackingNotesCell network={network} previewLength={NOTES_PREVIEW_LENGTH} />
        </FollowUpCard>
        <FollowUpCard title={`Relances (${network.reminders.length})`}>
          <NetworkTrackingRemindersCell network={network} display="all" />
        </FollowUpCard>
      </div>
    </div>
  );
}

type FollowUpCardProps = {
  title: string;
  tooltip?: string;
  children: ReactNode;
};

/**
 * Titled box of the follow-up section.
 */
function FollowUpCard({ title, tooltip, children }: FollowUpCardProps) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex items-center gap-1 text-xs text-(--text-mention-grey)">
        {title}
        {tooltip && <Tooltip title={tooltip} />}
      </div>
      {children}
    </div>
  );
}
