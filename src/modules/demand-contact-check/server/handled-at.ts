import { sql } from '@/server/db/kysely';

/**
 * Column to merge into the update of a demand status, on both demand tables: dates the first time the demand gets its
 * « Recontacté » status, which starts the delay of the contact check. Later passages keep the first date.
 */
export const resolveHandledAt = (isRecontacted: boolean) =>
  isRecontacted ? { handled_at: sql<Date>`coalesce(${sql.ref('handled_at')}, now())` } : {};
