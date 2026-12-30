import type { RawBuilder } from 'kysely';

import { kdb, sql } from '@/server/db/kysely';
import type { DB } from '@/server/db/kysely/database';

/** Admin accounts (the team) and accounts created locally (e.g. admin@fcu.local) keep their identity. */
const LOCAL_ACCOUNT_DOMAIN = '@fcu.local';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'];

/**
 * Database a production backup is restored into on the Coolify server before it replaces fcu_template
 * (infra/refresh-template.sh). No environment runs on it.
 */
export const isTemplateStagingDatabase = (databaseUrl: string) => new URL(databaseUrl).pathname === '/fcu_template_next';

/**
 * Guard: the command only runs against a local database or against the staging database of the template. Never
 * against a deployed one (production, staging, preprod, review apps).
 */
export const assertAnonymizableDatabase = (databaseUrl: string) => {
  const { hostname, pathname } = new URL(databaseUrl);
  if (!LOCAL_HOSTS.includes(hostname) && !isTemplateStagingDatabase(databaseUrl)) {
    throw new Error(
      `Refus d'anonymiser la base ${pathname.slice(1)} sur ${hostname} : seules une base locale et la base fcu_template_next sont acceptées.`
    );
  }
};

/**
 * Tables holding no personal data: reference and geographic data, networks, tiles, and what links rows together.
 * `files` (documents of the networks, geometry files of the change requests) and the addresses of the eligibility
 * tests are kept as they are, like every address.
 */
type TableWithoutPersonalData =
  | 'email_delivery_events'
  | `${string}_tiles`
  | 'bdnb_batenr'
  | 'bdnb_batiments'
  | 'besoins_en_chaleur_batiments'
  | 'communes'
  | 'conversion_sources'
  | 'custom_territories'
  | 'departements'
  | 'donnees_de_consos'
  | 'epci'
  | 'ept'
  | 'etudes_en_cours'
  | 'files'
  | 'ign_arrondissements_municipaux'
  | 'ign_communes'
  | 'ign_departements'
  | 'ign_regions'
  | 'matomo_stats'
  | 'network_change_request_files'
  | 'network_change_request_geometries'
  | 'network_files'
  | 'organizations'
  | 'pro_eligibility_tests_addresses'
  | 'quartiers_prioritaires_politique_ville'
  | 'reseaux_de_chaleur'
  | 'reseaux_de_froid'
  | 'tiles_metadata'
  | 'user_permissions'
  | 'user_tag_assignments'
  | 'user_tags'
  | 'zone_a_potentiel_chaud'
  | 'zone_a_potentiel_fort_chaud'
  | 'zone_a_potentiel_fort_froid'
  | 'zone_a_potentiel_froid'
  | 'zone_de_developpement_prioritaire'
  | 'zones_et_reseaux_en_construction';

/**
 * Number of rows rewritten in each table. Every table of the database is either listed above or a key of this report:
 * a new table does not compile until it is classified. A new column of an existing table is not caught.
 */
export type AnonymizationReport = Record<Exclude<keyof DB, TableWithoutPersonalData>, number>;

/** Events whose payload is a copy of a personal record and is not read by the events screen: emptied. */
const EVENT_TYPES_EMPTIED = [
  'demand_created',
  'demand_deleted',
  'pro_eligibility_test_created',
  'pro_eligibility_test_deleted',
  'pro_eligibility_test_renamed',
  'pro_eligibility_test_updated',
];

const ANONYMIZED_EMAIL = `anonymise${LOCAL_ACCOUNT_DOMAIN}`;
const ANONYMIZED_TEXT = '[anonymisé]';

/** Keys of the payload of the other events that hold an e-mail address or a free text, whatever the event type. */
const EVENT_KEY_REPLACEMENTS = {
  Commentaire: ANONYMIZED_TEXT,
  'Commentaire relance': ANONYMIZED_TEXT,
  comment: ANONYMIZED_TEXT,
  comment_fcu: ANONYMIZED_TEXT,
  comment_gestionnaire: ANONYMIZED_TEXT,
  commentaire: ANONYMIZED_TEXT,
  email: ANONYMIZED_EMAIL,
  note: ANONYMIZED_TEXT,
  object: ANONYMIZED_TEXT,
  to: ANONYMIZED_EMAIL,
  unrealizable_detail: ANONYMIZED_TEXT,
  user_email: ANONYMIZED_EMAIL,
};

/** Value of a jsonb object where the keys of `replacements` (a jsonb object) present in it take their new value. */
const replaceExistingKeys = (jsonb: RawBuilder<unknown>, replacements: RawBuilder<unknown>) =>
  sql<string>`${jsonb} || (SELECT coalesce(jsonb_object_agg(key, value), '{}') FROM jsonb_each(${replacements}) WHERE ${jsonb} ? key)`;

/**
 * Pseudonymizes every column holding personal data in a copy of the production database, keeping the data
 * representative: addresses, geometries, network assignments, statuses, dates and volumes are untouched.
 * Identities, contact details, free-text comments, email contents, IPs and secrets are replaced.
 * Admin accounts keep their email and password hash so the team logs in with its production credentials. Every other
 * account loses its hash (no password matches an empty one): a copy must not carry the real hashes of users around.
 * `databaseUrl` is the connection string of the database `kdb` points to, checked by the guard above.
 */
export const anonymizeDatabase = async (databaseUrl: string): Promise<AnonymizationReport> => {
  assertAnonymizableDatabase(databaseUrl);

  return await kdb.transaction().execute(async (trx) => {
    const users = await trx
      .updateTable('users')
      .set({
        activation_token: null,
        email: sql<string>`role || '-' || id::text || ${LOCAL_ACCOUNT_DOMAIN}`,
        first_name: 'Prénom',
        last_name: sql<string>`'Nom ' || left(id::text, 8)`,
        password: '',
        phone: null,
        preferences: sql`preferences || '{"email_signature": null}'::jsonb`,
        reset_token: null,
      })
      .where('role', '<>', 'admin')
      .where('email', 'not like', `%${LOCAL_ACCOUNT_DOMAIN}`)
      .executeTakeFirst();

    const demands = await trx
      .updateTable('demands')
      .set({
        awareness_detail: null,
        comment_fcu: null,
        comment_gestionnaire: null,
        comment_user: null,
        legacy_values: replaceExistingKeys(
          sql`legacy_values`,
          sql`jsonb_build_object(
            'Nom', 'Nom ' || left(id::text, 8),
            'Prénom', 'Prénom',
            'Mail', 'demande-' || id::text || ${LOCAL_ACCOUNT_DOMAIN},
            'Téléphone', '0600000000',
            'Commentaire', '',
            'Commentaire FCU', '',
            'Commentaires_internes_FCU', ''
          )`
        ),
        pending_assignment_change: sql`pending_assignment_change || '{"comment": null}'::jsonb`,
        requester_contact_comment: null,
        unrealizable_detail: null,
      })
      .executeTakeFirst();

    const demandsChaleurRenouvelable = await trx
      .updateTable('demands_chaleur_renouvelable')
      .set({
        admin_comment: '',
        archive_comment: null,
        awareness_detail: null,
        comments: null,
        email: sql<string>`'demande-fcr-' || id::text || ${LOCAL_ACCOUNT_DOMAIN}`,
        first_name: 'Prénom',
        last_name: sql<string>`'Nom ' || left(id::text, 8)`,
        phone: sql<string>`CASE WHEN phone = '' THEN '' ELSE '0600000000' END`,
        requester_contact_comment: null,
      })
      .executeTakeFirst();

    const demandEmails = await trx
      .updateTable('demand_emails')
      .set({
        body: '[contenu anonymisé]',
        cc: null,
        object: '[objet anonymisé]',
        reply_to: null,
        signature: null,
        to: sql<string>`'demande-' || demand_id::text || ${LOCAL_ACCOUNT_DOMAIN}`,
        user_email: sql<string>`'gestionnaire-' || id::text || ${LOCAL_ACCOUNT_DOMAIN}`,
      })
      .executeTakeFirst();

    const ccrtDemandEmails = await trx
      .updateTable('ccrt_demand_emails')
      .set({
        body: '[contenu anonymisé]',
        cc: '',
        object: '[objet anonymisé]',
        reply_to: '',
        signature: '',
        to: sql<string>`'demande-fcr-' || demand_id::text || ${LOCAL_ACCOUNT_DOMAIN}`,
      })
      .executeTakeFirst();

    const deliveries = await trx.deleteFrom('demand_notifications').executeTakeFirst();
    const requests = await trx.deleteFrom('access_requests').executeTakeFirst();
    const notes = await trx.updateTable('demand_notes').set({ body: '[note anonymisée]' }).executeTakeFirst();
    const networkNotes = await trx.updateTable('network_notes').set({ body: '[note anonymisée]' }).executeTakeFirst();
    const ccrtDemandNotes = await trx.updateTable('ccrt_demand_notes').set({ body: '[note anonymisée]' }).executeTakeFirst();

    // the templates of the gestionnaires carry their signature
    const emailTemplates = await trx.updateTable('email_templates').set({ body: '[contenu anonymisé]' }).executeTakeFirst();

    const blockedContacts = await trx
      .updateTable('email_blocked_contacts')
      .set({ email: sql<string>`'bloque-' || md5(email) || ${LOCAL_ACCOUNT_DOMAIN}` })
      .executeTakeFirst();

    // absent contact details stay absent: the requests imported from the FEDENE survey have none
    const networkChangeRequests = await trx
      .updateTable('network_change_requests')
      .set({
        contact_email: sql<string>`CASE WHEN contact_email IS NOT NULL THEN 'contact-' || id::text || ${LOCAL_ACCOUNT_DOMAIN} END`,
        contact_first_name: sql<string>`CASE WHEN contact_first_name IS NOT NULL THEN 'Prénom' END`,
        contact_function: null,
        contact_last_name: sql<string>`CASE WHEN contact_last_name IS NOT NULL THEN 'Nom ' || left(id::text, 8) END`,
        internal_comment: null,
        payload: replaceExistingKeys(
          sql`payload`,
          sql`jsonb_build_object(
            'commentaire', ${ANONYMIZED_TEXT}::text,
            'emailReferentCommercial', 'referent-' || id::text || ${LOCAL_ACCOUNT_DOMAIN},
            'informationsComplementaires', ${ANONYMIZED_TEXT}::text,
            'precisions', ${ANONYMIZED_TEXT}::text
          )`
        ),
      })
      .executeTakeFirst();

    // audit trail: keep the event, drop the identifying payload (identities, emails, free texts, field-level changes)
    const eventKeys = Object.keys(EVENT_KEY_REPLACEMENTS);
    const events = await trx
      .updateTable('events')
      .set({
        data: sql`CASE
          WHEN type = ANY(${EVENT_TYPES_EMPTIED}::text[]) THEN '{}'::jsonb
          ELSE (${replaceExistingKeys(sql`data`, sql`${JSON.stringify(EVENT_KEY_REPLACEMENTS)}::jsonb`)}) - 'changes'
        END`,
      })
      .where(sql<boolean>`type = ANY(${EVENT_TYPES_EMPTIED}::text[]) OR data ?| ${eventKeys}::text[] OR data ? 'changes'`)
      .executeTakeFirst();

    const conversionEvents = await trx
      .updateTable('conversion_events')
      .set({ ip: null, user_agent: null })
      .where(sql<boolean>`ip IS NOT NULL OR user_agent IS NOT NULL`)
      .executeTakeFirst();

    // the rules only match the IPs erased above
    const conversionIpRules = await trx.deleteFrom('conversion_ip_rules').executeTakeFirst();

    const simulations = await trx
      .updateTable('simulations_chaleur_renouvelable')
      .set({ ip: null, user_agent: null })
      .where(sql<boolean>`ip IS NOT NULL OR user_agent IS NOT NULL`)
      .executeTakeFirst();

    const reminders = await trx.updateTable('network_reminders').set({ note: null }).where('note', 'is not', null).executeTakeFirst();

    const proTests = await trx
      .updateTable('pro_eligibility_tests')
      .set({ name: sql<string>`'Test ' || left(id::text, 8)` })
      .executeTakeFirst();

    const comparateurConfigurations = await trx
      .updateTable('pro_comparateur_configurations')
      .set({ name: sql<string>`'Configuration ' || left(id::text, 8)` })
      .executeTakeFirst();

    // the file uploaded for an eligibility test stays in its job: its other columns are whatever the user had in it
    const jobs = await trx
      .updateTable('jobs')
      .set({ data: sql`data - 'content' - 'csvContent'` })
      .where(sql<boolean>`data ?| ARRAY['content', 'csvContent']`)
      .executeTakeFirst();

    // partner tokens: production hashes must not stay usable from a laptop
    const credentials = await trx
      .updateTable('organization_api_credentials')
      .set({ token_hash: sql<string>`md5(random()::text)` })
      .executeTakeFirst();

    return {
      access_requests: Number(requests.numDeletedRows),
      ccrt_demand_emails: Number(ccrtDemandEmails.numUpdatedRows),
      ccrt_demand_notes: Number(ccrtDemandNotes.numUpdatedRows),
      conversion_events: Number(conversionEvents.numUpdatedRows),
      conversion_ip_rules: Number(conversionIpRules.numDeletedRows),
      demand_emails: Number(demandEmails.numUpdatedRows),
      demand_notes: Number(notes.numUpdatedRows),
      demand_notifications: Number(deliveries.numDeletedRows),
      demands: Number(demands.numUpdatedRows),
      demands_chaleur_renouvelable: Number(demandsChaleurRenouvelable.numUpdatedRows),
      email_blocked_contacts: Number(blockedContacts.numUpdatedRows),
      email_templates: Number(emailTemplates.numUpdatedRows),
      events: Number(events.numUpdatedRows),
      jobs: Number(jobs.numUpdatedRows),
      network_change_requests: Number(networkChangeRequests.numUpdatedRows),
      network_notes: Number(networkNotes.numUpdatedRows),
      network_reminders: Number(reminders.numUpdatedRows),
      organization_api_credentials: Number(credentials.numUpdatedRows),
      pro_comparateur_configurations: Number(comparateurConfigurations.numUpdatedRows),
      pro_eligibility_tests: Number(proTests.numUpdatedRows),
      simulations_chaleur_renouvelable: Number(simulations.numUpdatedRows),
      users: Number(users.numUpdatedRows),
    };
  });
};
