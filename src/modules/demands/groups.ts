import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

export const closedStatuses: readonly string[] = [DEMANDE_STATUS.UNREALISABLE, DEMANDE_STATUS.ABANDONNED, DEMANDE_STATUS.DONE];
export const groupOf = (status: string | undefined) =>
  !status || status === DEMANDE_STATUS.TO_PROCESS ? 'a-traiter' : closedStatuses.includes(status) ? 'cloturees' : 'en-cours';
