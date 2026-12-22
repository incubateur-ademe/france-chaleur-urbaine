import type { ColumnFiltersState } from '@tanstack/react-table';
import { useMemo, useState } from 'react';

import SimplePage from '@/components/shared/page/SimplePage';
import AsyncButton from '@/components/ui/AsyncButton';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Heading from '@/components/ui/Heading';
import Link from '@/components/ui/Link';
import TableSimple, { type ColumnDef } from '@/components/ui/table/TableSimple';
import EmailDeliverabilityPanel from '@/modules/email/client/EmailDeliverabilityPanel';
import EmailUnblockButton from '@/modules/email/client/EmailUnblockButton';
import { getEmailBlockReasonLabel } from '@/modules/email/constants';
import { notify, toastErrors } from '@/modules/notification';
import trpc, { type RouterOutput } from '@/modules/trpc/client';
import { formatFrenchDateTime } from '@/utils/date';

type BlockedContact = RouterOutput['email']['deliverability']['listBlockedContacts'][number];

const accountLabels = { active: 'Actif', deactivated: 'Désactivé', none: 'Aucun' } as const;
const accountLabel = (contact: BlockedContact) =>
  contact.user_id === null ? accountLabels.none : contact.user_active ? accountLabels.active : accountLabels.deactivated;
// a blocked address of a deactivated account needs no action: hidden unless the admin widens the filter
const defaultColumnFilters: ColumnFiltersState = [{ id: 'user', value: { [accountLabels.active]: true, [accountLabels.none]: true } }];

/**
 * Admin inventory of the locally excluded addresses for transactional emails: reason, date, linked account
 * and demands, per-address detail and explicit unblock.
 */
const EmailDeliverabilityPage = () => {
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const { data: blockedContacts, isLoading } = trpc.email.deliverability.listBlockedContacts.useQuery();
  const { data: settings } = trpc.email.deliverability.getSettings.useQuery();
  const { data: lastSyncAt } = trpc.email.deliverability.getLastSyncAt.useQuery();
  const sync = trpc.email.deliverability.sync.useMutation();
  const handleSync = toastErrors(async () => {
    await sync.mutateAsync();
    await utils.email.deliverability.invalidate();
    notify('success', 'Synchronisation avec Scaleway TEM terminée');
  });
  const columns: ColumnDef<BlockedContact>[] = useMemo(
    () => [
      {
        accessorKey: 'email',
        cell: ({ row }) => (
          <Button size="small" priority="tertiary no outline" className="px-1!" onClick={() => setSelectedEmail(row.original.email)}>
            {row.original.email}
          </Button>
        ),
        header: 'Email',
        width: '380px',
      },
      {
        accessorFn: (row) => getEmailBlockReasonLabel(row.reason_code),
        filterType: 'Facets',
        header: 'Raison',
        id: 'reason',
      },
      {
        accessorKey: 'blocked_at',
        cellType: 'DateTime',
        filterType: 'Range',
        header: 'Bloqué le',
        width: '150px',
      },
      {
        accessorFn: accountLabel,
        cell: ({ row }) =>
          row.original.user_id ? (
            <Link href={`/admin/users?userId=${row.original.user_id}`} isExternal>
              {accountLabel(row.original)}
            </Link>
          ) : (
            <span className="text-faded">{accountLabels.none}</span>
          ),
        filterType: 'Facets',
        header: 'Compte FCU',
        id: 'user',
        width: '150px',
      },
      {
        accessorKey: 'demands_count',
        align: 'right',
        cell: ({ row }) =>
          row.original.demands_count > 0 ? (
            <Link
              href={`/admin/demandes?demands_search=${encodeURIComponent(row.original.email)}`}
              isExternal
              title="Voir les demandes de cette adresse"
            >
              {row.original.demands_count}
            </Link>
          ) : (
            <span className="text-faded">0</span>
          ),
        filterType: 'Range',
        header: 'Demandes',
        width: '160px',
      },
      {
        align: 'right',
        cell: ({ row }) => (
          <EmailUnblockButton
            email={row.original.email}
            reasonCode={row.original.reason_code}
            onUnblocked={() => utils.email.deliverability.listBlockedContacts.invalidate()}
          />
        ),
        enableSorting: false,
        header: '',
        id: 'actions',
        width: '60px',
      },
    ],
    [utils]
  );

  return (
    <SimplePage title="Délivrabilité des emails" mode="authenticated" layout="center">
      <Heading as="h1" color="blue-france">
        Délivrabilité des emails
      </Heading>
      <p className="mb-4">
        Adresses exclues de tous les envois après un rejet définitif ou une détection de spam chez Scaleway TEM. Le blocage est appliqué dès
        la détection par la vérification périodique, sans expiration. Un déblocage explicite est nécessaire pour reprendre les envois.
        Cliquer sur une adresse affiche le détail et permet de la débloquer.
      </p>
      <div className="flex flex-wrap items-center gap-4 mb-4">
        <AsyncButton size="small" priority="secondary" iconId="ri-refresh-line" disabled={!settings?.configured} onClick={handleSync}>
          Synchroniser maintenant
        </AsyncButton>
        <span className="text-sm text-faded">
          {lastSyncAt ? `Dernière synchronisation le ${formatFrenchDateTime(new Date(lastSyncAt))}` : 'Aucune synchronisation connue'}
        </span>
      </div>
      <TableSimple
        columns={columns}
        data={blockedContacts ?? []}
        loading={isLoading}
        enableGlobalFilter
        enableFiltersDialog
        columnFilters={defaultColumnFilters}
        padding="sm"
        initialSortingState={[{ desc: true, id: 'blocked_at' }]}
        export={{ fileName: 'emails-bloques', sheetName: 'Emails bloqués' }}
      />
      <Dialog
        title={`Délivrabilité de ${selectedEmail}`}
        size="lg"
        open={!!selectedEmail}
        onOpenChange={(open) => !open && setSelectedEmail(null)}
      >
        {selectedEmail && <EmailDeliverabilityPanel email={selectedEmail} autoLoadEvents />}
      </Dialog>
    </SimplePage>
  );
};

export default EmailDeliverabilityPage;
