import { Table, TableColumn, TableRow, Text } from '@/modules/email/react-email/components';

import { getHousingTypeLabel } from './chaleur-renouvelable';

/** A demand whose status has not changed for months, as the reminder lists it. `housingType` only for an accompaniment demand. */
export type StuckDemand = {
  address: string;
  housingType?: string;
  id: string;
  /** Date of the last status change, already formatted: a date, or a wording when it is unknown. */
  lastChange: string;
  status: string;
};

/** What the reminder tells an account about its stuck demands: how many per status, and the oldest ones in detail. */
export type StuckDemandsDigest = {
  /** Every stuck demand of the account, detailed or not. */
  demandCount: number;
  demands: StuckDemand[];
  statuses: { count: number; oldestChange: string; status: string }[];
};

/**
 * Body shared by the reminders of the stuck demands (managers and CCRT): the count per status, then the oldest demands
 * and how many are left out.
 */
export function StuckDemandsTables({ demandCount, demands, statuses }: StuckDemandsDigest) {
  const remainingDemandCount = demandCount - demands.length;
  const hasHousingType = demands.some((demand) => demand.housingType !== undefined);

  return (
    <>
      <Table>
        <TableRow>
          <TableColumn style={{ fontWeight: 'bold' }}>Statut actuel</TableColumn>
          <TableColumn style={{ fontWeight: 'bold' }}>Demandes</TableColumn>
          <TableColumn style={{ fontWeight: 'bold' }}>Plus ancienne</TableColumn>
        </TableRow>
        {statuses.map((status) => (
          <TableRow key={status.status}>
            <TableColumn>{status.status}</TableColumn>
            <TableColumn>{status.count}</TableColumn>
            <TableColumn>{status.oldestChange}</TableColumn>
          </TableRow>
        ))}
      </Table>

      <Text style={{ fontSize: '16px', fontWeight: 'bold', marginTop: '16px' }}>
        {remainingDemandCount > 0 ? `Les ${demands.length} plus anciennes` : 'Demandes concernées'}
      </Text>
      <Table>
        <TableRow>
          <TableColumn style={{ fontWeight: 'bold' }}>Adresse</TableColumn>
          {hasHousingType && <TableColumn style={{ fontWeight: 'bold' }}>Type de logement</TableColumn>}
          <TableColumn style={{ fontWeight: 'bold' }}>Statut actuel</TableColumn>
          <TableColumn style={{ fontWeight: 'bold' }}>Dernier changement</TableColumn>
        </TableRow>
        {demands.map((demand) => (
          <TableRow key={demand.id}>
            <TableColumn>{demand.address}</TableColumn>
            {hasHousingType && <TableColumn>{demand.housingType && getHousingTypeLabel(demand.housingType)}</TableColumn>}
            <TableColumn>{demand.status}</TableColumn>
            <TableColumn>{demand.lastChange}</TableColumn>
          </TableRow>
        ))}
      </Table>

      {remainingDemandCount > 0 && (
        <Text style={{ fontStyle: 'italic' }}>
          … et {remainingDemandCount} {remainingDemandCount > 1 ? 'autres demandes concernées' : 'autre demande concernée'}.
        </Text>
      )}
    </>
  );
}
