import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/email', () => ({ sendEmailTemplate: vi.fn().mockResolvedValue({ messageId: 'message' }) }));
vi.mock('@/server/services/addresseInformation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/services/addresseInformation')>()),
  getCityEligilityStatus: vi.fn().mockResolvedValue({ basedOnCity: true, cityHasFuturNetwork: false, cityHasNetwork: true }),
  getEligilityStatus: vi
    .fn()
    .mockResolvedValue({ distance: 20, gestionnaire: 'Gestionnaire', inPDP: true, isEligible: true, name: 'Réseau test' }),
}));
vi.mock('@/modules/chaleur-renouvelable/server/ccrt-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/chaleur-renouvelable/server/ccrt-access')>()),
  getCcrtTerritory: vi.fn().mockResolvedValue({ commune_code: '75101' }),
  hasCcrtTerritoryCoverage: vi.fn().mockResolvedValue(true),
}));

import { businessRules } from '@/modules/app/business-rules';
import { hasCcrtTerritoryCoverage } from '@/modules/chaleur-renouvelable/server/ccrt-access';
import { sendEmailTemplate } from '@/modules/email';
import { sharedStore } from '@/modules/security/server/rate-limit';
import { kdb } from '@/server/db/kysely';
import { cleanDatabase, seedDemandeChaleurRenouvelable } from '@/tests/fixtures';
import { uuid } from '@/tests/helpers';
import { createTestCaller, testUsers } from '@/tests/trpc-helpers';

import type { SaveResultInput } from '../constants';
import { sendSavedResultReminders } from './result-reminder';

const input = {
  acceptedTerms: true,
  email: 'visitor@example.fr',
  result: {
    address: '10 rue de Rivoli, 75001 Paris',
    buildingType: 'immeuble_chauffage_collectif',
    cityCode: '75101',
    kind: 'heat-network',
    latitude: 48.8566,
    longitude: 2.3522,
  },
} satisfies SaveResultInput;
const readSaved = () =>
  kdb
    .selectFrom('saved_results')
    .select([
      'id',
      'email',
      'result',
      'terms_accepted_at',
      'reminder_due_at',
      'reminder_cancelled_at',
      'reminder_claimed_at',
      'reminder_sent_at',
      'cancellation_token',
      'result_sent_at',
    ])
    .executeTakeFirstOrThrow();
const makeDue = () =>
  kdb
    .updateTable('saved_results')
    .set({ reminder_due_at: new Date('2026-01-01') })
    .execute();

beforeEach(async () => {
  await cleanDatabase();
  vi.mocked(sendEmailTemplate).mockReset().mockResolvedValue({ messageId: 'message' });
  vi.mocked(hasCcrtTerritoryCoverage).mockReset().mockResolvedValue(true);
  sharedStore.resetAll();
});

describe('savedResults public routes', () => {
  it.each([null, testUsers.admin, testUsers.professionnel, testUsers.gestionnaire, testUsers.ccrt])(
    'allows saving without a particular role: %j',
    async (user) => {
      await createTestCaller(user).savedResults.save({ ...input, email: ' Visitor@Example.FR ' });
      const saved = await readSaved();
      expect(saved.email).toStrictEqual(input.email);
      expect(saved.result).toMatchObject({ ...input.result, distanceCategory: 'close', network: { name: 'Réseau test' } });
      expect(saved.reminder_due_at.getTime() - saved.terms_accepted_at.getTime()).toStrictEqual(
        businessRules.savedResultReminderDays.value * 86400000
      );
      expect(saved.result_sent_at).toStrictEqual(saved.terms_accepted_at);
      expect(sendEmailTemplate).toHaveBeenCalledWith(
        'resultats.demandeur.envoi-resultat',
        { email: input.email },
        { cancellationToken: saved.cancellation_token, result: saved.result, savedAt: saved.terms_accepted_at.toISOString() },
        { onExcluded: 'skip', savedResultId: saved.id, subject: `[France Chaleur Urbaine] Votre résultat pour le ${input.result.address}` }
      );
    }
  );

  it('keeps the most recent successful result when SMTP replies arrive in reverse order', async () => {
    const caller = createTestCaller(null);
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<{ messageId: string }>();
    vi.mocked(sendEmailTemplate).mockImplementationOnce(async () => {
      started.resolve();
      return pending.promise;
    });
    const first = caller.savedResults.save(input);
    await started.promise;
    const address = '20 rue de Rivoli, 75001 Paris';
    await caller.savedResults.save({ ...input, result: { ...input.result, address } });
    pending.resolve({ messageId: 'earlier' });
    await first;
    expect((await readSaved()).result.address).toStrictEqual(address);
  });

  it('keeps the previous successful snapshot when a replacement fails', async () => {
    const caller = createTestCaller(null);
    await caller.savedResults.save(input);
    const original = await readSaved();
    vi.mocked(sendEmailTemplate).mockRejectedValueOnce(new Error('SMTP unavailable'));
    await expect(caller.savedResults.save({ ...input, result: { ...input.result, address: 'Paris' } })).rejects.toThrow();
    expect(await readSaved()).toStrictEqual(original);
  });

  it('accepts a heating mode alone and rejects an unspecified network result', async () => {
    const caller = createTestCaller(null);
    const result = { ...input.result, buildingType: undefined };
    await expect(caller.savedResults.save({ ...input, result })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await caller.savedResults.save({ ...input, result: { ...result, heatingType: 'individuel' } });
    const saved = await readSaved();
    expect(saved.result).toMatchObject({ heatingType: 'individuel' });
    expect(saved.result).not.toHaveProperty('buildingType');
  });

  it('keeps city-level results distinct from a point eligibility test', async () => {
    await createTestCaller(null).savedResults.save({ ...input, result: { ...input.result, address: 'Paris', isCity: true } });
    const saved = await readSaved();
    expect(saved.result).toMatchObject({ cityNetwork: { basedOnCity: true, cityHasNetwork: true }, distanceCategory: 'far', isCity: true });
    expect(saved.result).not.toHaveProperty('network');
  });

  it('replaces the latest result and postpones the only pending reminder, preserving the cancellation token', async () => {
    await createTestCaller(null).savedResults.save(input);
    const original = await readSaved();
    await makeDue();
    await createTestCaller(null).savedResults.save({
      ...input,
      result: {
        ...input.result,
        address: '20 rue de Rivoli, 75001 Paris',
        kind: 'renewable',
        parameters: {},
        solutionIds: ['collective-geothermal-heat-pump'],
      },
    });
    const updated = await readSaved();
    expect(await kdb.selectFrom('saved_results').select('id').execute()).toStrictEqual([{ id: original.id }]);
    expect({
      address: updated.result.address,
      id: updated.id,
      pending: updated.reminder_claimed_at,
      token: updated.cancellation_token,
    }).toStrictEqual({ address: '20 rue de Rivoli, 75001 Paris', id: original.id, pending: null, token: original.cancellation_token });
    expect(updated.result.kind).toStrictEqual('renewable');
    expect(updated.reminder_due_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('cancels without an account, remains cancelled after another save and replies neutrally to an unknown token', async () => {
    await createTestCaller(null).savedResults.save(input);
    const saved = await readSaved();
    await createTestCaller(null).savedResults.cancelReminder({ token: saved.cancellation_token });
    await createTestCaller(null).savedResults.save(input);
    await makeDue();
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(sendEmailTemplate).not.toHaveBeenCalled();
    await expect(createTestCaller(null).savedResults.cancelReminder({ token: uuid(999) })).resolves.toBeUndefined();
  });

  it.each([
    { acceptedTerms: true, email: 'invalid' },
    { acceptedTerms: false, email: input.email },
  ])('rejects invalid email or unchecked terms: %j', async (contact) => {
    await expect(createTestCaller(null).savedResults.save({ ...input, ...contact })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(sendEmailTemplate).not.toHaveBeenCalled();
  });

  it('only accepts up to three known solutions and stores their catalog labels', async () => {
    const caller = createTestCaller(null);
    const result = {
      ...input.result,
      kind: 'renewable',
      parameters: {},
      solutionIds: ['collective-geothermal-heat-pump'],
    } satisfies SaveResultInput['result'];
    await caller.savedResults.save({ ...input, result });
    expect((await readSaved()).result).toMatchObject({ solutions: ['PAC géothermique'] });
    await expect(
      caller.savedResults.save({ ...input, result: { ...result, solutionIds: Array.from({ length: 4 }, () => result.solutionIds[0]) } })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(sendEmailTemplate).toHaveBeenCalledTimes(1);
  });

  it('limits public sends per IP', async () => {
    for (let attempt = 0; attempt < businessRules.savedResultEmailsPerHour.value; attempt++) {
      await createTestCaller(null).savedResults.save(input);
    }
    await expect(createTestCaller(null).savedResults.save(input)).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(sendEmailTemplate).toHaveBeenCalledTimes(businessRules.savedResultEmailsPerHour.value);
  });
});

describe('unique saved result reminders', () => {
  it('does not send early, then sends once even for concurrent cron runs and subsequent saves', async () => {
    await createTestCaller(null).savedResults.save(input);
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(sendEmailTemplate).not.toHaveBeenCalled();
    await makeDue();
    await Promise.all([sendSavedResultReminders(), sendSavedResultReminders()]);
    expect(sendEmailTemplate).toHaveBeenCalledTimes(1);
    expect(await readSaved()).toMatchObject({ reminder_claimed_at: expect.any(Date), reminder_sent_at: expect.any(Date) });
    await createTestCaller(null).savedResults.save(input);
    await makeDue();
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(sendEmailTemplate).not.toHaveBeenCalled();
  });

  it.each(['classic', 'renewable'])('suppresses reminders after a %s demand with the same email, regardless of case', async (kind) => {
    await createTestCaller(null).savedResults.save(input);
    await makeDue();
    if (kind === 'classic') {
      await kdb
        .insertInto('demands')
        .values({ legacy_values: JSON.stringify({ Mail: 'VISITOR@EXAMPLE.FR' }), validated: false })
        .execute();
    } else {
      await seedDemandeChaleurRenouvelable({ email: 'VISITOR@EXAMPLE.FR' });
    }
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(sendEmailTemplate).not.toHaveBeenCalled();
  });

  it.each([true, false])('rechecks current CCRT coverage when sending: %s', async (covered) => {
    await createTestCaller(null).savedResults.save({
      ...input,
      result: {
        ...input.result,
        kind: 'renewable',
        parameters: { construction_id: 'building' },
        solutionIds: ['collective-geothermal-heat-pump'],
      },
    });
    await makeDue();
    vi.mocked(hasCcrtTerritoryCoverage).mockResolvedValue(covered);
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(hasCcrtTerritoryCoverage).toHaveBeenCalledTimes(1);
    expect(sendEmailTemplate).toHaveBeenCalledWith(
      'resultats.demandeur.rappel-resultat',
      { email: input.email },
      expect.objectContaining({ isCcrtDemandEligible: covered, reminder: true }),
      expect.objectContaining({ savedResultId: expect.any(String) })
    );
  });

  it('ignores requests submitted before the latest save in both journeys', async () => {
    await kdb
      .insertInto('demands')
      .values({ created_at: new Date('2020-01-01'), legacy_values: JSON.stringify({ Mail: input.email }), validated: false })
      .execute();
    await seedDemandeChaleurRenouvelable({ email: input.email });
    await kdb
      .updateTable('demands_chaleur_renouvelable')
      .set({ created_at: new Date('2020-01-01') })
      .execute();
    await createTestCaller(null).savedResults.save(input);
    await makeDue();
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(sendEmailTemplate).toHaveBeenCalledTimes(1);
  });

  it('orients a house to France Rénov even in a covered territory', async () => {
    await createTestCaller(null).savedResults.save({
      ...input,
      result: {
        ...input.result,
        buildingType: 'maison_individuelle',
        kind: 'renewable',
        parameters: {},
        solutionIds: ['house-air-water-heat-pump'],
      },
    });
    await makeDue();
    await sendSavedResultReminders();
    expect(hasCcrtTerritoryCoverage).not.toHaveBeenCalled();
    expect(sendEmailTemplate).toHaveBeenLastCalledWith(
      'resultats.demandeur.rappel-resultat',
      { email: input.email },
      expect.objectContaining({ isCcrtDemandEligible: false }),
      expect.anything()
    );
  });

  it('continues the batch and retries a failed coverage lookup on the next run', async () => {
    const caller = createTestCaller(null);
    await caller.savedResults.save({
      ...input,
      result: { ...input.result, kind: 'renewable', parameters: {}, solutionIds: ['collective-geothermal-heat-pump'] },
    });
    await caller.savedResults.save({ ...input, email: 'second@example.fr' });
    await makeDue();
    vi.mocked(sendEmailTemplate).mockClear();
    vi.mocked(hasCcrtTerritoryCoverage).mockRejectedValueOnce(new Error('coverage unavailable'));
    await expect(sendSavedResultReminders()).rejects.toThrow(AggregateError);
    expect(sendEmailTemplate).toHaveBeenCalledTimes(1);
    await sendSavedResultReminders();
    expect(vi.mocked(sendEmailTemplate).mock.calls.map((call) => call[1].email)).toStrictEqual(['second@example.fr', input.email]);
  });

  it('does not schedule a reminder when the immediate send is excluded', async () => {
    vi.mocked(sendEmailTemplate).mockResolvedValueOnce(null);
    await createTestCaller(null).savedResults.save(input);
    await makeDue();
    vi.mocked(sendEmailTemplate).mockClear();
    await sendSavedResultReminders();
    expect(sendEmailTemplate).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'save'])('checks for a concurrent %s before claiming the reminder', async (action) => {
    const caller = createTestCaller(null);
    await caller.savedResults.save({
      ...input,
      result: { ...input.result, kind: 'renewable', parameters: {}, solutionIds: ['collective-geothermal-heat-pump'] },
    });
    const original = await readSaved();
    await makeDue();
    vi.mocked(hasCcrtTerritoryCoverage).mockImplementationOnce(async () => {
      if (action === 'cancel') {
        await caller.savedResults.cancelReminder({ token: original.cancellation_token });
      } else {
        await caller.savedResults.save(input);
      }
      return true;
    });
    await sendSavedResultReminders();
    const saved = await readSaved();
    expect(saved.reminder_sent_at).toBeNull();
    if (action === 'save') {
      expect(saved.reminder_claimed_at).toBeNull();
      expect(saved.reminder_due_at.getTime()).toBeGreaterThan(Date.now());
    } else {
      expect(saved.reminder_cancelled_at).toBeInstanceOf(Date);
    }
  });

  it('keeps the reminder claimed after SMTP failure, preventing retries with uncertain delivery', async () => {
    await createTestCaller(null).savedResults.save(input);
    await makeDue();
    vi.mocked(sendEmailTemplate).mockClear().mockRejectedValueOnce(new Error('SMTP disconnected'));
    await expect(sendSavedResultReminders()).rejects.toThrow(AggregateError);
    await sendSavedResultReminders();
    expect(sendEmailTemplate).toHaveBeenCalledTimes(1);
    expect(await readSaved()).toMatchObject({ reminder_claimed_at: expect.any(Date), reminder_sent_at: null });
  });
});
