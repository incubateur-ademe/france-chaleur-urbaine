import { businessRules } from '@/modules/app/business-rules';
import {
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_IRRELEVANT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS,
} from '@/modules/chaleur-renouvelable/constants';
import { getNearestNetwork } from '@/modules/demands/constants';
import { sendEmailTemplate } from '@/modules/email';
import { skipExcludedEmail } from '@/modules/email/server/exclusions';
import type { NetworkType } from '@/modules/reseaux/constants';
import { kdb, sql } from '@/server/db/kysely';
import { logger } from '@/server/helpers/logger';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';
import { processInParallel } from '@/utils/async';
import { dayjs } from '@/utils/date';

import { formatEmailDate } from '../constants';
import { claimOnceOnlyEmail, type DemandRef, isNotSent, releaseOnceOnlyEmail } from './demand-state';

/**
 * Cron: asks the requesters whether they have been contacted, `contactCheckDelayDays` after their demand first got its
 * « Recontacté » status. Once per demand, for both connection demands and accompaniment demands.
 * Nothing is sent while the demand is back to « À traiter » or refused, nor once the requester answered.
 */
export const sendContactChecks = async () => {
  const handledBefore = dayjs().subtract(businessRules.contactCheckDelayDays.value, 'day').toDate();
  const heatNetworkCount = await sendHeatNetworkChecks(handledBefore);
  const renewableHeatCount = await sendRenewableHeatChecks(handledBefore);

  logger.info('contact checks sent', { heat_network_count: heatNetworkCount, renewable_heat_count: renewableHeatCount });
};

/** A demand filed longer than this before it was taken in charge is too old to be checked. */
const oldestCheckedDeposit = sql<Date>`${sql.ref('handled_at')} - ${sql.lit(`${businessRules.contactCheckMaxDemandAgeMonths.value} months`)}::interval`;

/** Sends the contact check of a demand unless another run already did, and frees the reservation when the send fails. */
const sendContactCheck = async (demand: DemandRef, send: (token: string) => Promise<unknown>) => {
  const claim = await claimOnceOnlyEmail(demand, 'contact_check');
  if (!claim) {
    return;
  }
  try {
    await send(claim.token);
  } catch (error) {
    await releaseOnceOnlyEmail(demand, 'contact_check');
    throw error;
  }
};

/** Connection demands: the email names the manager and the network displayed on the network page. */
const sendHeatNetworkChecks = async (handledBefore: Date) => {
  const demands = await kdb
    .selectFrom('demands')
    .select(['id', 'legacy_values', 'network_id', 'network_type', 'extension_id'])
    .where('validated', '=', true)
    .where('deleted_at', 'is', null)
    .where('network_id', 'is not', null)
    .where('requester_contacted', 'is', null)
    .where('handled_at', '<=', handledBefore)
    .where(isNotSent('contact_check'))
    // a demand without status is « À traiter »: `not in` leaves it out as well
    .where((eb) => eb(eb.ref('legacy_values', '->>').key('Status'), 'not in', ['', DEMANDE_STATUS.TO_PROCESS, DEMANDE_STATUS.UNREALISABLE]))
    .where((eb) => eb(sql<Date>`(${eb.ref('legacy_values', '->>').key('Date de la demande')})::timestamptz`, '>=', oldestCheckedDeposit))
    .execute();
  const networkLabels = await getNetworkLabels(demands.flatMap((demand) => getNearestNetwork(demand) ?? []));

  await processInParallel(
    demands,
    businessRules.emailSendConcurrency.value,
    skipExcludedEmail(async (demand) => {
      const network = getNearestNetwork(demand);
      const networkLabel = network ? networkLabels.get(getNetworkKey(network)) : undefined;
      await sendContactCheck({ id: demand.id, kind: 'demand' }, (token) =>
        sendEmailTemplate(
          'demands.demandeur.verification-contact',
          { email: demand.legacy_values.Mail },
          {
            address: demand.legacy_values.Adresse,
            date: formatEmailDate(demand.legacy_values['Date de la demande']),
            firstName: demand.legacy_values.Prénom ?? '',
            managerName: networkLabel?.managerName || null,
            networkName: networkLabel?.networkName || null,
            token,
          },
          { demandId: demand.id }
        )
      );
    })
  );
  return demands.length;
};

const getNetworkKey = (network: { id: number; type: NetworkType }) => `${network.type}:${network.id}`;

/** Name and manager of networks, as displayed on their page (FCU correction when there is one, survey value otherwise). */
const getNetworkLabels = async (networks: { id: number; type: NetworkType }[]) => {
  const idsOfType = (type: NetworkType) => networks.filter((network) => network.type === type).map((network) => network.id);
  const heatNetworkIds = idsOfType('reseau_de_chaleur');
  const networkUnderConstructionIds = idsOfType('reseau_en_construction');
  const [heatNetworks, networksUnderConstruction] = await Promise.all([
    heatNetworkIds.length > 0
      ? kdb
          .selectFrom('reseaux_de_chaleur')
          .select(['id_fcu', 'nom_reseau', 'Gestionnaire'])
          .where('id_fcu', 'in', heatNetworkIds)
          .execute()
      : [],
    networkUnderConstructionIds.length > 0
      ? kdb
          .selectFrom('zones_et_reseaux_en_construction')
          .select(['id_fcu', 'nom_reseau', 'gestionnaire'])
          .where('id_fcu', 'in', networkUnderConstructionIds)
          .execute()
      : [],
  ]);
  return new Map([
    ...heatNetworks.map(
      (network) =>
        [
          getNetworkKey({ id: network.id_fcu, type: 'reseau_de_chaleur' }),
          { managerName: network.Gestionnaire, networkName: network.nom_reseau },
        ] as const
    ),
    ...networksUnderConstruction.map(
      (network) =>
        [
          getNetworkKey({ id: network.id_fcu, type: 'reseau_en_construction' }),
          { managerName: network.gestionnaire, networkName: network.nom_reseau },
        ] as const
    ),
  ]);
};

/** Accompaniment demands: the email names the structure of the CCRT account that took the demand in charge. */
const sendRenewableHeatChecks = async (handledBefore: Date) => {
  const demands = await kdb
    .selectFrom('demands_chaleur_renouvelable')
    .select(['id', 'email', 'first_name', 'address', 'created_at'])
    // an archived demand is never validated (`ccrt_archive_state` constraint)
    .where('validated', '=', true)
    .where('requester_contacted', 'is', null)
    .where('handled_at', '<=', handledBefore)
    .where(isNotSent('contact_check'))
    .where('status', 'not in', [DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS, DEMANDE_CHALEUR_RENOUVELABLE_STATUS_IRRELEVANT])
    .where('created_at', '>=', oldestCheckedDeposit)
    .execute();
  const advisorNames = await getAdvisorNames(demands.map((demand) => demand.id));

  await processInParallel(
    demands,
    businessRules.emailSendConcurrency.value,
    skipExcludedEmail(async (demand) => {
      await sendContactCheck({ id: demand.id, kind: 'ccrt_demand' }, (token) =>
        sendEmailTemplate(
          'demands.demandeur.verification-contact-chaleur-renouvelable',
          { email: demand.email },
          {
            address: demand.address,
            advisorName: advisorNames.get(demand.id) || null,
            date: formatEmailDate(demand.created_at),
            firstName: demand.first_name,
            token,
          },
          { ccrtDemandId: demand.id }
        )
      );
    })
  );
  return demands.length;
};

/**
 * No CCRT is assigned to an accompaniment demand: the advisor named to the requester is the structure of the account
 * that first gave the demand its « Recontacté pour premier échange » status, read from the audit events.
 */
const getAdvisorNames = async (demandIds: string[]) => {
  if (demandIds.length === 0) {
    return new Map<string, string | null>();
  }
  const firstContacts = await kdb
    .selectFrom('events')
    .innerJoin('users', 'users.id', 'events.author_id')
    .select(['events.context_id', 'users.structure_name'])
    .distinctOn('events.context_id')
    .where('events.context_type', '=', 'ccrt_demand')
    .where('events.type', '=', 'ccrt_demand_updated')
    .where('events.context_id', 'in', demandIds)
    .where(sql<boolean>`${sql.ref('events.data')}->'changes'->'status'->>'to' = ${DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT}`)
    .orderBy('events.context_id')
    .orderBy('events.created_at')
    .execute();
  return new Map(firstContacts.map((firstContact) => [firstContact.context_id, firstContact.structure_name]));
};
