import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fcrLegacyValueKeys } from '@/modules/demands/constants';
import { sendEmailTemplate } from '@/modules/email';
import { EmailExcludedError } from '@/modules/email/server/exclusions';
import { uuid } from '@/tests/helpers';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

vi.mock('@/modules/email', () => ({
  sendEmailTemplate: vi.fn().mockResolvedValue(undefined),
}));

import { sendUnrealizableDemandEmailIfNeeded } from './unrealizable-email';

const demandId = uuid(301);
const sentEmail = vi.mocked(sendEmailTemplate);

function createDemand(status?: DEMANDE_STATUS) {
  return {
    id: demandId,
    legacy_values: {
      Adresse: '10 Rue de Rivoli 75001 Paris',
      'Date de la demande': '2026-09-01T12:00:00.000Z',
      Logement: 25,
      Mail: 'demandeur@example.fr',
      ...(status ? { Status: status } : {}),
    },
  } satisfies Parameters<typeof sendUnrealizableDemandEmailIfNeeded>[0]['currentDemand'];
}

describe('sendUnrealizableDemandEmailIfNeeded', () => {
  beforeEach(() => {
    sentEmail.mockClear();
  });

  it('envoie l’email, tracé sur la demande, lors du passage en Non réalisable', async () => {
    await sendUnrealizableDemandEmailIfNeeded({
      currentDemand: createDemand(DEMANDE_STATUS.TO_PROCESS),
      nextStatus: DEMANDE_STATUS.UNREALISABLE,
    });

    expect(sentEmail.mock.calls).toStrictEqual([
      [
        'demands.demandeur.raccordement-non-realisable',
        { email: 'demandeur@example.fr' },
        { address: '10 Rue de Rivoli 75001 Paris', originDemandId: demandId },
        { demandId, onExcluded: 'skip' },
      ],
    ]);
  });

  it('transmet les solutions chaleur renouvelable stockées sur la demande', async () => {
    const currentDemand = createDemand(DEMANDE_STATUS.TO_PROCESS);

    await sendUnrealizableDemandEmailIfNeeded({
      currentDemand: {
        ...currentDemand,
        legacy_values: {
          ...currentDemand.legacy_values,
          [fcrLegacyValueKeys.alternativeHeatingSolutions]: ['PAC géothermique', 'Chaudière à bois', 'PAC air-eau collective'],
          [fcrLegacyValueKeys.simulationUrl]: '/chaleur-renouvelable/resultat?adresse=10+Rue+de+Rivoli+75001+Paris',
        },
      },
      nextStatus: DEMANDE_STATUS.UNREALISABLE,
    });

    expect(sentEmail.mock.calls).toStrictEqual([
      [
        'demands.demandeur.raccordement-non-realisable',
        { email: 'demandeur@example.fr' },
        {
          address: '10 Rue de Rivoli 75001 Paris',
          alternativeHeatingSolutions: ['PAC géothermique', 'Chaudière à bois', 'PAC air-eau collective'],
          originDemandId: demandId,
          simulationUrl: '/chaleur-renouvelable/resultat?adresse=10+Rue+de+Rivoli+75001+Paris',
        },
        { demandId, onExcluded: 'skip' },
      ],
    ]);
  });

  it('n’envoie rien si le statut cible n’est pas Non réalisable', async () => {
    await sendUnrealizableDemandEmailIfNeeded({
      currentDemand: createDemand(DEMANDE_STATUS.TO_PROCESS),
      nextStatus: DEMANDE_STATUS.RECONTACTED,
    });

    expect(sentEmail.mock.calls).toStrictEqual([]);
  });

  it('does not fail the status update when the requester is excluded from emails', async () => {
    sentEmail.mockImplementationOnce(async (_type, _recipient, _props, options) => {
      if (options.onExcluded !== 'skip') {
        throw new EmailExcludedError();
      }
      return null;
    });

    await expect(
      sendUnrealizableDemandEmailIfNeeded({
        currentDemand: createDemand(DEMANDE_STATUS.TO_PROCESS),
        nextStatus: DEMANDE_STATUS.UNREALISABLE,
      })
    ).resolves.toStrictEqual(undefined);
  });

  it('n’envoie rien si la demande était déjà Non réalisable', async () => {
    await sendUnrealizableDemandEmailIfNeeded({
      currentDemand: createDemand(DEMANDE_STATUS.UNREALISABLE),
      nextStatus: DEMANDE_STATUS.UNREALISABLE,
    });

    expect(sentEmail.mock.calls).toStrictEqual([]);
  });

  it('n’envoie rien si la demande est classée comme erronée ou doublon', async () => {
    await sendUnrealizableDemandEmailIfNeeded({
      currentDemand: createDemand(DEMANDE_STATUS.TO_PROCESS),
      nextStatus: DEMANDE_STATUS.UNREALISABLE,
      reason: 'demande_erronee',
    });

    expect(sentEmail.mock.calls).toStrictEqual([]);
  });
});
