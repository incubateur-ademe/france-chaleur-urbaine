import { businessRules } from '@/modules/app/business-rules';
import { getCcrtDemandesUrl } from '@/modules/chaleur-renouvelable/server/ccrt-notifications';
import { sendEmailTemplate } from '@/modules/email';
import { recordEmailsSent, type SentEmail } from '@/modules/email/server/audit';
import { getUsersWithAccessToDemand, networkPermissionCoversTerritory } from '@/modules/permissions/server/demand-access';
import { kdb } from '@/server/db/kysely';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';
import { processInParallel } from '@/utils/async';

import { formatEmailDate } from '../constants';
import { claimOnceOnlyEmail, type DemandRef } from './demand-state';

type Account = { id: string; email: string };

/**
 * Reminds the people in charge of a demand whose requester answered « no » to the contact check, once per demand.
 * Sends the reminder to every account in charge of the demand and traces it once on the demand, with the accounts actually reached.
 * The reservation is kept when a send fails: sending again would reach twice the accounts that already got it.
 */
export const remindPeopleInCharge = async (demand: DemandRef) => {
  const claim = await claimOnceOnlyEmail(demand, 'contact_check_reminder');
  if (!claim) {
    return;
  }
  const reminder = demand.kind === 'demand' ? await buildHeatNetworkReminder(demand.id) : await buildRenewableHeatReminder(demand.id);
  const sentEmails: SentEmail[] = [];
  try {
    await processInParallel(reminder.accounts, businessRules.emailSendConcurrency.value, async (account) => {
      const sent = await reminder.send(account);
      if (!sent) {
        return;
      }
      sentEmails.push({
        emailType: reminder.emailType,
        recipient: { id: account.id, message_id: sent.messageId, type: 'user' },
        trace: demand.kind === 'demand' ? { demandId: demand.id } : { ccrtDemandId: demand.id },
      });
    });
  } finally {
    await recordEmailsSent(sentEmails);
  }
};

/**
 * Managers of a connection demand: the active accounts holding a permission on its network that covers the territory of
 * the demand, whatever their notification preferences.
 */
const buildHeatNetworkReminder = async (demandId: string) => {
  const demand = await kdb
    .selectFrom('demands')
    .select(['legacy_values', 'handled_at', 'network_id', 'network_type', 'commune_code', 'arrondissement_code'])
    .where('id', '=', demandId)
    .executeTakeFirstOrThrow();
  const accounts: Account[] =
    demand.network_id !== null && demand.network_type !== null
      ? await kdb
          .selectFrom('users')
          .innerJoin('user_permissions', 'user_permissions.user_id', 'users.id')
          .select(['users.id', 'users.email'])
          .distinct()
          .where('users.active', '=', true)
          .where((eb) => eb.or([eb('user_permissions.rcu_access', 'is', null), eb('user_permissions.rcu_access', '=', 'write')]))
          .where('user_permissions.type', '=', demand.network_type)
          .where('user_permissions.resource_id', '=', String(demand.network_id))
          .where((eb) =>
            networkPermissionCoversTerritory(
              eb.ref('user_permissions.territory_codes'),
              eb.val(demand.commune_code),
              eb.val(demand.arrondissement_code)
            )
          )
          .execute()
      : [];
  const emailType = 'demands.gestionnaire.demandeur-non-contacte' as const;
  return {
    accounts,
    emailType,
    send: (account: Account) =>
      sendEmailTemplate(
        emailType,
        account,
        {
          address: demand.legacy_values.Adresse,
          handledDate: demand.handled_at ? formatEmailDate(demand.handled_at) : null,
          status: demand.legacy_values.Status || DEMANDE_STATUS.TO_PROCESS,
        },
        { onExcluded: 'skip', trace: false }
      ),
  };
};

/** No CCRT is assigned to an accompaniment demand: every active CCRT account with access to it is reminded. */
const buildRenewableHeatReminder = async (demandId: string) => {
  const demand = await kdb
    .selectFrom('demands_chaleur_renouvelable')
    .select([
      'address',
      'status',
      'handled_at',
      'validated',
      'commune_code',
      'epci_code',
      'ept_code',
      'departement_code',
      'region_code',
      'custom_territory_ids',
    ])
    .where('id', '=', demandId)
    .executeTakeFirstOrThrow();
  const accounts: Account[] = await getUsersWithAccessToDemand(
    { ...demand, arrondissement_code: null, network_id: null, network_organization_id: null, network_type: null },
    'renewableHeat'
  );
  const emailType = 'demands.ccrt.demandeur-non-contacte' as const;
  return {
    accounts,
    emailType,
    send: (account: Account) =>
      sendEmailTemplate(
        emailType,
        account,
        {
          address: demand.address,
          demandUrl: getCcrtDemandesUrl(demandId),
          // the token only exists once the check was sent, which requires `handled_at`
          handledDate: formatEmailDate(demand.handled_at ?? new Date()),
          status: demand.status,
        },
        { onExcluded: 'skip', trace: false }
      ),
  };
};
