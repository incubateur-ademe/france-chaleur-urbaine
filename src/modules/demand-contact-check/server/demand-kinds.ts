import { dayjs } from '@/utils/date';

/** The two kinds of demands the contact check covers, named after their audit event context, with their table. */
export const demandTables = {
  ccrt_demand: 'demands_chaleur_renouvelable',
  demand: 'demands',
} as const;
export type DemandKind = keyof typeof demandTables;
export type DemandRef = { kind: DemandKind; id: string };

/** Date as written in the emails of the contact check. */
export const formatEmailDate = (date: Date | string) => dayjs(date).tz('Europe/Paris').format('DD/MM/YYYY');
