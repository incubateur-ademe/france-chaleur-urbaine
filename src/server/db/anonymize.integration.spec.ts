import { describe, expect, it } from 'vitest';

import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedDemandeChaleurRenouvelable, seedTableUser } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import type { TestCase } from '@/tests/trpc-helpers';

import { anonymizeDatabase, assertAnonymizableDatabase } from './anonymize';

const testDatabaseUrl = process.env.DATABASE_URL ?? 'postgres://fcu_test:fcu_test_pass@localhost:5433/fcu_test';

describe('assertAnonymizableDatabase', () => {
  const cases: TestCase<string, boolean>[] = [
    { expectedOutput: true, input: 'postgres://user:pass@localhost:5433/fcu_test', label: 'local database → accepted' },
    {
      expectedOutput: true,
      input: 'postgres://postgres@postgres-abc123:5432/fcu_template_next',
      label: 'staging database of the template on a server → accepted',
    },
    { expectedOutput: false, input: 'postgres://user:pass@db.osc-fr1.scalingo-dbs.com:33001/prod', label: 'production → refused' },
    {
      expectedOutput: false,
      input: 'postgres://fcu:pass@postgres-abc123:5432/fcu_preprod',
      label: 'database of an environment on a server → refused',
    },
    { expectedOutput: false, input: 'postgres://fcu:pass@postgres-abc123:5432/fcu_template', label: 'template on a server → refused' },
  ];

  it.each(cases)('$label', ({ input, expectedOutput }) => {
    const assertion = expect(() => assertAnonymizableDatabase(input));
    if (expectedOutput) {
      assertion.not.toThrow();
    } else {
      assertion.toThrow(/Refus d'anonymiser/);
    }
  });
});

describe('anonymizeDatabase', () => {
  it('pseudonymizes personal data, keeps admin accounts and erases the password hash of the others', async () => {
    await cleanDatabase();
    await seedTableUser([
      {
        email: 'jean.dupont@example.com',
        first_name: 'Jean',
        id: uuid(1),
        last_name: 'Dupont',
        password: 'hash-à-effacer',
        phone: '0612345678',
        role: 'gestionnaire',
      },
      { email: 'marie.martin@ademe.fr', first_name: 'Marie', id: uuid(2), last_name: 'Martin', password: 'hash-inchangé', role: 'admin' },
    ]);
    await kdb
      .insertInto('demands')
      .values({
        comment_user: 'Appelez-moi le soir',
        id: uuid(3),
        legacy_values: JSON.stringify({
          Adresse: '1 rue de la Paix 75002 Paris',
          'Date de la demande': '2026-01-01',
          Logement: 12,
          Mail: 'jean.dupont@example.com',
          Nom: 'Dupont',
          Prénom: 'Jean',
          Téléphone: '0612345678',
        }),
      })
      .execute();

    const report = await anonymizeDatabase(testDatabaseUrl);

    const users = await kdb
      .selectFrom('users')
      .select(['id', 'email', 'first_name', 'last_name', 'phone', 'password'])
      .orderBy('id')
      .execute();
    const demand = await kdb
      .selectFrom('demands')
      .select(['comment_user', 'legacy_values'])
      .where('id', '=', uuid(3))
      .executeTakeFirstOrThrow();
    expect(report.users).toStrictEqual(1);
    expect(users).toStrictEqual([
      {
        email: `gestionnaire-${uuid(1)}@fcu.local`,
        first_name: 'Prénom',
        id: uuid(1),
        last_name: `Nom ${uuid(1).slice(0, 8)}`,
        password: '',
        phone: null,
      },
      { email: 'marie.martin@ademe.fr', first_name: 'Marie', id: uuid(2), last_name: 'Martin', password: 'hash-inchangé', phone: null },
    ]);
    expect(demand).toStrictEqual({
      comment_user: null,
      legacy_values: {
        Adresse: '1 rue de la Paix 75002 Paris',
        'Date de la demande': '2026-01-01',
        Logement: 12,
        Mail: `demande-${uuid(3)}@fcu.local`,
        Nom: `Nom ${uuid(3).slice(0, 8)}`,
        Prénom: 'Prénom',
        Téléphone: '0600000000',
      },
    });
  });

  it('pseudonymizes the contact details, free texts and IPs of the other tables', async () => {
    await cleanDatabase();
    const ccrtDemand = await seedDemandeChaleurRenouvelable({ admin_comment: 'Rappeler M. Dupont', phone: '0612345678' });
    await kdb
      .insertInto('ccrt_demand_emails')
      .values({
        body: 'Bonjour M. Dupont',
        cc: 'copie@example.com',
        demand_id: ccrtDemand.id,
        id: uuid(1),
        object: 'Votre projet',
        reply_to: 'conseiller@example.com',
        signature: 'Marie Martin',
        to: 'demandeur@example.fr',
      })
      .execute();
    await kdb.insertInto('ccrt_demand_notes').values({ body: 'M. Dupont préfère le soir', demand_id: ccrtDemand.id }).execute();
    await kdb
      .insertInto('network_change_requests')
      .values([
        {
          contact_email: 'paul.durand@example.com',
          contact_first_name: 'Paul',
          contact_function: 'Directeur',
          contact_last_name: 'Durand',
          contact_structure: 'Ville de Lyon',
          contact_type: 'collectivite',
          id: uuid(2),
          internal_comment: 'Vu avec Paul',
          kind: 'trace_existant',
          network_label: 'Réseau de Lyon',
          payload: JSON.stringify({ emailReferentCommercial: 'commercial@example.com', gestionnaire: 'Dalkia' }),
        },
        { contact_type: 'exploitant', id: uuid(3), kind: 'enquete', network_label: 'Réseau de Paris', payload: JSON.stringify({}) },
      ])
      .execute();
    await kdb
      .insertInto('simulations_chaleur_renouvelable')
      .values({
        ccrt_demand_available: false,
        heat_network_available: true,
        housing_type: 'immeuble_chauffage_collectif',
        id: uuid(4),
        ip: '203.0.113.7',
        page: '/chaleur-renouvelable',
        route: '/chaleur-renouvelable',
        user_agent: 'Mozilla/5.0',
      })
      .execute();
    await kdb.insertInto('conversion_ip_rules').values({ disposition: 'exclude', ip: '203.0.113.7', reason: 'Bureau' }).execute();
    await kdb
      .insertInto('jobs')
      .values({
        data: JSON.stringify({ content: 'adresse;nom\n1 rue de la Paix;Dupont', hasHeaders: true }),
        id: uuid(5),
        status: 'finished',
        type: 'pro_eligibility_test',
      })
      .execute();
    await kdb
      .insertInto('events')
      .values([
        { data: JSON.stringify({ email: 'jean.dupont@example.com', lastName: 'Dupont' }), id: uuid(6), type: 'demand_created' },
        {
          data: JSON.stringify({ key: 'relance', object: 'Relance de M. Dupont', to: 'jean.dupont@example.com' }),
          id: uuid(7),
          type: 'demand_email_sent',
        },
        { data: JSON.stringify({ Commentaire: 'Appeler M. Dupont', Status: 'En attente' }), id: uuid(8), type: 'demand_updated' },
        { data: JSON.stringify({ name: 'reseaux_de_chaleur' }), id: uuid(9), type: 'build_tiles' },
      ])
      .execute();

    const report = await anonymizeDatabase(testDatabaseUrl);

    expect(report).toStrictEqual({
      ccrt_demand_emails: 1,
      ccrt_demand_notes: 1,
      conversion_events: 0,
      conversion_ip_rules: 1,
      demand_emails: 0,
      demands: 0,
      demands_chaleur_renouvelable: 1,
      email_blocked_contacts: 0,
      email_templates: 0,
      events: 3,
      jobs: 1,
      network_change_requests: 2,
      network_reminders: 0,
      organization_api_credentials: 0,
      pro_comparateur_configurations: 0,
      pro_eligibility_tests: 0,
      saved_results: 0,
      simulations_chaleur_renouvelable: 1,
      users: 0,
    });
    expect(
      await kdb.selectFrom('demands_chaleur_renouvelable').select(['admin_comment', 'email', 'phone']).executeTakeFirstOrThrow()
    ).toStrictEqual({ admin_comment: '', email: `demande-fcr-${ccrtDemand.id}@fcu.local`, phone: '0600000000' });
    expect(
      await kdb.selectFrom('ccrt_demand_emails').select(['body', 'cc', 'object', 'reply_to', 'signature', 'to']).executeTakeFirstOrThrow()
    ).toStrictEqual({
      body: '[contenu anonymisé]',
      cc: '',
      object: '[objet anonymisé]',
      reply_to: '',
      signature: '',
      to: `demande-fcr-${ccrtDemand.id}@fcu.local`,
    });
    expect(await kdb.selectFrom('ccrt_demand_notes').select('body').executeTakeFirstOrThrow()).toStrictEqual({ body: '[note anonymisée]' });
    expect(
      await kdb
        .selectFrom('network_change_requests')
        .select([
          'id',
          'contact_email',
          'contact_first_name',
          'contact_function',
          'contact_last_name',
          'contact_structure',
          'internal_comment',
          'payload',
        ])
        .orderBy('id')
        .execute()
    ).toStrictEqual([
      {
        contact_email: `contact-${uuid(2)}@fcu.local`,
        contact_first_name: 'Prénom',
        contact_function: null,
        contact_last_name: `Nom ${uuid(2).slice(0, 8)}`,
        contact_structure: 'Ville de Lyon',
        id: uuid(2),
        internal_comment: null,
        payload: { emailReferentCommercial: `referent-${uuid(2)}@fcu.local`, gestionnaire: 'Dalkia' },
      },
      {
        contact_email: null,
        contact_first_name: null,
        contact_function: null,
        contact_last_name: null,
        contact_structure: null,
        id: uuid(3),
        internal_comment: null,
        payload: {},
      },
    ]);
    expect(await kdb.selectFrom('simulations_chaleur_renouvelable').select(['ip', 'user_agent']).executeTakeFirstOrThrow()).toStrictEqual({
      ip: null,
      user_agent: null,
    });
    expect(await kdb.selectFrom('conversion_ip_rules').select('ip').execute()).toStrictEqual([]);
    expect(await kdb.selectFrom('jobs').select('data').executeTakeFirstOrThrow()).toStrictEqual({ data: { hasHeaders: true } });
    expect(await kdb.selectFrom('events').select(['id', 'data']).orderBy('id').execute()).toStrictEqual([
      { data: {}, id: uuid(6) },
      { data: { key: 'relance', object: '[anonymisé]', to: 'anonymise@fcu.local' }, id: uuid(7) },
      { data: { Commentaire: '[anonymisé]', Status: 'En attente' }, id: uuid(8) },
      { data: { name: 'reseaux_de_chaleur' }, id: uuid(9) },
    ]);
  });
});

it('deletes saved result contacts, snapshots and cancellation tokens from anonymized database copies', async () => {
  await cleanDatabase();
  await kdb
    .insertInto('saved_results')
    .values({
      email: 'visitor@example.fr',
      reminder_due_at: new Date(),
      result: JSON.stringify({
        address: '10 rue de Rivoli, 75001 Paris',
        buildingType: 'immeuble_chauffage_collectif',
        cityCode: '75101',
        kind: 'heat-network',
        latitude: 48.8566,
        longitude: 2.3522,
      }),
      terms_accepted_at: new Date(),
    })
    .execute();
  const report = await anonymizeDatabase(testDatabaseUrl);
  expect(report.saved_results).toStrictEqual(1);
  expect(await kdb.selectFrom('saved_results').select(['email', 'result', 'cancellation_token']).execute()).toStrictEqual([]);
});
