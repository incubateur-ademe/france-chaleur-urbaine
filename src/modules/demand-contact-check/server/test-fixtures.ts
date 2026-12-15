import { DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT } from '@/modules/chaleur-renouvelable/constants';
import { kdb } from '@/server/db/kysely';
import { type SeedDemandInput, seedDemand, seedDemandeChaleurRenouvelable, seedTableUser, seedUserPermissions } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

/** Seeds shared by the integration specs of the contact check: demands due for their check, and the accounts in charge of them. */

export const NETWORK_ID = 7501;
const DEPARTEMENT = '13';

export const managerId = uuid(801); // permission on the network of the demands
const inactiveManagerId = uuid(802); // same permission, inactive account
const otherNetworkManagerId = uuid(803); // permission on another network
export const ccrtId = uuid(804); // CCRT with access to the accompaniment demands
export const otherCcrtId = uuid(805); // CCRT of another territory

export const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
/** Date as the emails of the contact check write it. */
export const formatDate = (date: Date) => date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });

/** A connection demand due for its contact check, unless overridden. */
export const seedDueDemand = ({ legacy, ...overrides }: SeedDemandInput = {}) =>
  seedDemand({
    handled_at: daysAgo(61),
    legacy: {
      Adresse: '15 rue Victor Renelle 93240 Stains',
      'Date de la demande': daysAgo(90).toISOString(),
      Prénom: 'Alain',
      Status: DEMANDE_STATUS.RECONTACTED,
      ...legacy,
    },
    network_id: NETWORK_ID,
    network_type: 'reseau_de_chaleur',
    ...overrides,
  });

/** An accompaniment demand due for its contact check, unless overridden. */
export const seedDueRenewableHeatDemand = (overrides: Parameters<typeof seedDemandeChaleurRenouvelable>[0] = {}) =>
  seedDemandeChaleurRenouvelable({
    created_at: daysAgo(90),
    departement_code: DEPARTEMENT,
    handled_at: daysAgo(61),
    status: DEMANDE_CHALEUR_RENOUVELABLE_STATUS_FIRST_CONTACT,
    validated: true,
    ...overrides,
  });

export const getContactCheckState = (table: 'demands' | 'demands_chaleur_renouvelable', demandId: string) =>
  kdb
    .selectFrom(table)
    .select(['requester_contacted', 'requester_contact_comment', 'requester_token', 'sent_emails'])
    .where('id', '=', demandId)
    .executeTakeFirstOrThrow();

export const listEvents = () => kdb.selectFrom('events').select(['context_id', 'context_type', 'data', 'type']).orderBy('type').execute();

/** Managers of the network and CCRT accounts, with the permissions that put them in charge or not. */
export const seedAccounts = async () => {
  await seedTableUser([
    { id: managerId, role: 'gestionnaire' },
    { active: false, id: inactiveManagerId, role: 'gestionnaire' },
    { id: otherNetworkManagerId, role: 'gestionnaire' },
    { id: ccrtId, role: 'ccrt', structure_name: 'ALEC Test' },
    { id: otherCcrtId, role: 'ccrt', structure_name: 'Autre structure' },
  ]);
  await seedUserPermissions([
    { resource_id: String(NETWORK_ID), type: 'reseau_de_chaleur', user_id: managerId },
    { resource_id: String(NETWORK_ID), type: 'reseau_de_chaleur', user_id: inactiveManagerId },
    { resource_id: '9999', type: 'reseau_de_chaleur', user_id: otherNetworkManagerId },
    { resource_id: DEPARTEMENT, type: 'departement', user_id: ccrtId },
    { resource_id: '75', type: 'departement', user_id: otherCcrtId },
  ]);
};
