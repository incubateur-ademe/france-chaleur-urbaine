import * as Sentry from '@sentry/nextjs';
import { TRPCError } from '@trpc/server';
import type { z } from 'zod';

import { businessRules } from '@/modules/app/business-rules';
import {
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_IRRELEVANT,
  DEMANDE_CHALEUR_RENOUVELABLE_STATUS_TO_PROCESS,
} from '@/modules/chaleur-renouvelable/constants';
import { getCcrtDemandesUrl } from '@/modules/chaleur-renouvelable/server/ccrt-notifications';
import { getNearestNetwork } from '@/modules/demands/constants';
import { sendEmailTemplate } from '@/modules/email';
import { recordEmailsSent, type SentEmail } from '@/modules/email/server/audit';
import { createEvent } from '@/modules/events/server/service';
import { getUsersWithAccessToDemand } from '@/modules/permissions/server/demand-access';
import type { NetworkType } from '@/modules/reseaux/constants';
import { kdb, sql } from '@/server/db/kysely';
import { logger } from '@/server/helpers/logger';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';
import { processInParallel } from '@/utils/async';
import { dayjs } from '@/utils/date';

import type { OnceOnlyDemandEmail, zAddContactCheckCommentInput, zSubmitContactCheckAnswerInput } from '../constants';

/** The two kinds of demands the contact check covers, named after their audit event context, with their table. */
const demandTables = {
  ccrt_demand: 'demands_chaleur_renouvelable',
  demand: 'demands',
} as const;
type DemandKind = keyof typeof demandTables;
type DemandRef = { kind: DemandKind; id: string };

const formatDate = (date: Date | string) => dayjs(date).tz('Europe/Paris').format('DD/MM/YYYY');

const isNotSent = (email: OnceOnlyDemandEmail) => sql<boolean>`not (${sql.ref('sent_emails')} ? ${email}::text)`;

/** A demand filed longer than this before it was taken in charge is too old to be checked. */
const oldestCheckedDeposit = sql<Date>`${sql.ref('handled_at')} - ${sql.lit(`${businessRules.contactCheckMaxDemandAgeMonths.value} months`)}::interval`;

/**
 * Reserves a once-only email of a demand before it is sent, so that two runs can never send it twice.
 * Returns the token of the requester links (created with the first reservation), or undefined when the email is already reserved.
 */
const claimOnceOnlyEmail = async (demand: DemandRef, email: OnceOnlyDemandEmail) =>
  await kdb
    .updateTable(demandTables[demand.kind])
    .set({
      requester_token: sql<string>`coalesce(${sql.ref('requester_token')}, gen_random_uuid())`,
      sent_emails: sql`${sql.ref('sent_emails')} || ${JSON.stringify({ [email]: new Date().toISOString() })}::jsonb`,
    })
    .where('id', '=', demand.id)
    .where(isNotSent(email))
    .returning(sql<string>`${sql.ref('requester_token')}`.as('token'))
    .executeTakeFirst();

/** Gives a reserved email back after a failed send, so that the next run tries again. */
const releaseOnceOnlyEmail = async (demand: DemandRef, email: OnceOnlyDemandEmail) => {
  await kdb
    .updateTable(demandTables[demand.kind])
    .set({ sent_emails: sql`${sql.ref('sent_emails')} - ${email}::text` })
    .where('id', '=', demand.id)
    .execute();
};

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

  await processInParallel(demands, businessRules.emailSendConcurrency.value, async (demand) => {
    const network = getNearestNetwork(demand);
    const networkLabel = network ? networkLabels.get(getNetworkKey(network)) : undefined;
    await sendContactCheck({ id: demand.id, kind: 'demand' }, (token) =>
      sendEmailTemplate(
        'demands.demandeur.verification-contact',
        { email: demand.legacy_values.Mail },
        {
          address: demand.legacy_values.Adresse,
          date: formatDate(demand.legacy_values['Date de la demande']),
          firstName: demand.legacy_values.Prénom ?? '',
          managerName: networkLabel?.managerName || null,
          networkName: networkLabel?.networkName || null,
          token,
        },
        { demandId: demand.id }
      )
    );
  });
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

  await processInParallel(demands, businessRules.emailSendConcurrency.value, async (demand) => {
    await sendContactCheck({ id: demand.id, kind: 'ccrt_demand' }, (token) =>
      sendEmailTemplate(
        'demands.demandeur.verification-contact-chaleur-renouvelable',
        { email: demand.email },
        {
          address: demand.address,
          advisorName: advisorNames.get(demand.id) || null,
          date: formatDate(demand.created_at),
          firstName: demand.first_name,
          token,
        },
        { ccrtDemandId: demand.id }
      )
    );
  });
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

const findDemandByToken = async (token: string): Promise<DemandRef | null> => {
  const [demand, renewableHeatDemand] = await Promise.all([
    kdb.selectFrom('demands').select('id').where('requester_token', '=', token).where('deleted_at', 'is', null).executeTakeFirst(),
    kdb.selectFrom('demands_chaleur_renouvelable').select('id').where('requester_token', '=', token).executeTakeFirst(),
  ]);
  if (demand) {
    return { id: demand.id, kind: 'demand' };
  }
  return renewableHeatDemand ? { id: renewableHeatDemand.id, kind: 'ccrt_demand' } : null;
};

/** Whether the token of an answer link still matches a demand: lets the page say so instead of failing on a click. */
export const isContactCheckTokenKnown = async (token: string) => (await findDemandByToken(token)) !== null;

const linkNoLongerValid = () => new TRPCError({ code: 'NOT_FOUND', message: 'Ce lien n’est plus valide.' });

/**
 * Records whether the requester has been contacted (the token of the email link is the only credential).
 * A « no » reminds the people in charge of the demand, once per demand; a failed reminder never fails the answer.
 * Returns false when the token matches no demand.
 */
export const recordContactCheckAnswer = async (token: string, contacted: boolean) => {
  const demand = await findDemandByToken(token);
  if (!demand) {
    return false;
  }

  await kdb
    .updateTable(demandTables[demand.kind])
    .set({ requester_contacted: contacted, updated_at: new Date() })
    .where('id', '=', demand.id)
    .execute();
  await createEvent({
    context_id: demand.id,
    context_type: demand.kind,
    data: { recontacted: contacted },
    type: 'demand_satisfaction_submitted',
  });

  if (!contacted) {
    await remindPeopleInCharge(demand).catch((error) => {
      Sentry.captureException(error, { tags: { demand_id: demand.id } });
      logger.error('contact check reminder failed', { demand_id: demand.id, error });
    });
  }
  return true;
};

/** Requester: answers the contact check from the page (see `recordContactCheckAnswer`). */
export const submitContactCheckAnswer = async ({ token, contacted }: z.infer<typeof zSubmitContactCheckAnswerInput>) => {
  if (!(await recordContactCheckAnswer(token, contacted))) {
    throw linkNoLongerValid();
  }
};

/** Requester: adds a free comment after answering the contact check. */
export const addContactCheckComment = async ({ token, comment }: z.infer<typeof zAddContactCheckCommentInput>) => {
  const demand = await findDemandByToken(token);
  if (!demand) {
    throw linkNoLongerValid();
  }

  await kdb
    .updateTable(demandTables[demand.kind])
    .set({ requester_contact_comment: comment, updated_at: new Date() })
    .where('id', '=', demand.id)
    .execute();
  await createEvent({
    context_id: demand.id,
    context_type: demand.kind,
    data: { comment },
    type: 'demand_satisfaction_comment_submitted',
  });
};

type Account = { id: string; email: string };

/**
 * Sends the reminder to every account in charge of the demand and traces it once on the demand, with the accounts actually reached.
 * The reservation is kept when a send fails: sending again would reach twice the accounts that already got it.
 */
const remindPeopleInCharge = async (demand: DemandRef) => {
  const claim = await claimOnceOnlyEmail(demand, 'contact_check_reminder');
  if (!claim) {
    return;
  }
  const reminder = demand.kind === 'demand' ? await buildHeatNetworkReminder(demand.id) : await buildRenewableHeatReminder(demand.id);
  const sentEmails: SentEmail[] = [];
  try {
    await processInParallel(reminder.accounts, businessRules.emailSendConcurrency.value, async (account) => {
      const sent = await reminder.send(account);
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

/** Managers of a connection demand: the active accounts holding a permission on its network, whatever their notification preferences. */
const buildHeatNetworkReminder = async (demandId: string) => {
  const demand = await kdb
    .selectFrom('demands')
    .select(['legacy_values', 'handled_at', 'network_id', 'network_type'])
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
          .where('user_permissions.type', '=', demand.network_type)
          .where('user_permissions.resource_id', '=', String(demand.network_id))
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
          handledDate: demand.handled_at ? formatDate(demand.handled_at) : null,
          status: demand.legacy_values.Status || DEMANDE_STATUS.TO_PROCESS,
        },
        { trace: false }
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
    { ...demand, network_id: null, network_organization_id: null, network_type: null },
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
          handledDate: formatDate(demand.handled_at ?? new Date()),
          status: demand.status,
        },
        { trace: false }
      ),
  };
};
