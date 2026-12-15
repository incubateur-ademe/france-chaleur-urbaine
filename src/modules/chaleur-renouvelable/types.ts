import type { RouterInput, RouterOutput } from '@/modules/trpc/client';

export type CcrtDemand = RouterOutput['batEnr']['ccrt']['listDemandesChaleurRenouvelable']['items'][number] &
  Partial<
    Pick<
      RouterOutput['batEnr']['admin']['listDemandesChaleurRenouvelable']['items'][number],
      | 'awareness_source'
      | 'awareness_detail'
      | 'access_users'
      | 'last_ccrt_status_change'
      | 'origin'
      | 'requester_contacted'
      | 'requester_contact_comment'
    >
  >;
export type CcrtDemandUpdate = RouterInput['batEnr']['ccrt']['updateDemandeChaleurRenouvelable']['values'];

export type CcrtFollowUp = RouterOutput['batEnr']['ccrt']['getFollowUp'];
