import { businessRules } from '@/modules/app/business-rules';
import { formatEmailDate } from '@/modules/demand-contact-check/constants';
import type { StuckDemandsDigest } from '@/modules/email/templates/demands/demandes-sans-evolution';
import { dayjs } from '@/utils/date';

/**
 * What the reminders of the stuck demands share, for connection demands (managers) and accompaniment demands (CCRT): a demand
 * is stuck when it is in progress and its status has not changed for `stuckDemandMonths`, the same definition as the
 * « demandes bloquées » of the network tracking.
 */

/** Wording of a status date the audit log does not know: the demand got its status before the log started (December 2025). */
const UNKNOWN_STATUS_DATE = 'antérieur à 2026';

/** One stuck demand of one account in charge of it. `housing_type` only for an accompaniment demand. */
type StuckDemandRow = {
  address: string;
  demand_id: string;
  email: string;
  housing_type?: string;
  id: string;
  status: string;
  status_changed_at: Date | null;
};

/** A demand whose status has not changed since this date is stuck; so is one whose status date is unknown. */
export const getStuckDemandsLimit = () => dayjs().subtract(businessRules.stuckDemandMonths.value, 'month').toDate();

/** Subject of the reminders: `demandKind` completes « demande(s) » for the accompaniment demands. */
export const getStuckDemandsSubject = (demandCount: number, demandKind = '') =>
  `[France Chaleur Urbaine] ${demandCount} ${demandCount > 1 ? 'demandes' : 'demande'}${demandKind} sans évolution depuis plus de ${businessRules.stuckDemandMonths.display}`;

const formatStatusDate = (date: Date | null) => (date ? formatEmailDate(date) : UNKNOWN_STATUS_DATE);

/**
 * Turns the stuck demands, one row per account and demand, oldest status first, into one reminder per account: the count per
 * status in the order of `statuses`, and the oldest demands detailed.
 */
export const groupStuckDemandsByAccount = (rows: StuckDemandRow[], statuses: readonly string[]) =>
  [...Map.groupBy(rows, (row) => row.id).values()].map((accountRows) => ({
    digest: {
      demandCount: accountRows.length,
      demands: accountRows.slice(0, businessRules.stuckDemandReminderListedDemands.value).map((row) => ({
        address: row.address,
        ...(row.housing_type !== undefined && { housingType: row.housing_type }),
        id: row.demand_id,
        lastChange: formatStatusDate(row.status_changed_at),
        status: row.status,
      })),
      statuses: statuses.flatMap((status) => {
        const statusRows = accountRows.filter((row) => row.status === status);
        return statusRows.length > 0
          ? [{ count: statusRows.length, oldestChange: formatStatusDate(statusRows[0].status_changed_at), status }]
          : [];
      }),
    } satisfies StuckDemandsDigest,
    email: accountRows[0].email,
    id: accountRows[0].id,
  }));
