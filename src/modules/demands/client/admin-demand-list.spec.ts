import { describe, expect, it } from 'vitest';

import { businessRules } from '@/modules/app/business-rules';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { adminQueues, duplicateIds, inQueue } from './admin-demand-list';

describe('admin demand list', () => {
  it.each([
    { expected: ['a-valider', 'all'], status: DEMANDE_STATUS.TO_PROCESS, validated: false },
    { expected: ['a-traiter', 'all'], status: DEMANDE_STATUS.TO_PROCESS, validated: true },
    { expected: ['en-cours', 'all'], status: DEMANDE_STATUS.RECONTACTED, validated: true },
    { expected: ['all'], status: DEMANDE_STATUS.DONE, validated: true },
    { expected: ['all'], status: DEMANDE_STATUS.ABANDONNED, validated: true },
    { expected: ['all'], status: DEMANDE_STATUS.UNREALISABLE, validated: true },
  ])('groups $status when validated=$validated', ({ status, validated, expected }) => {
    const demand = { pending_assignment_change: null, Status: status, validated };
    expect(adminQueues.filter(({ key }) => inQueue(demand, key)).map(({ key }) => key)).toStrictEqual(expected);
  });

  it('flags only later submissions with matching address and email within the deduplication window', () => {
    const first = { Adresse: '1 rue du Test', created_at: new Date(0).toISOString(), id: 'initial', Mail: 'test@example.fr' };
    const second = { ...first, Adresse: '1 RUE DU TEST', created_at: new Date(1000).toISOString(), id: 'second', Mail: 'TEST@example.fr' };
    const later = {
      ...second,
      created_at: new Date(1000 + businessRules.demandDedupWindowDays.value * 86400000).toISOString(),
      id: 'later',
    };
    expect(
      duplicateIds([
        later,
        second,
        first,
        { ...second, id: 'other', Mail: 'other@example.fr' },
        { ...second, Adresse: '2 rue du Test', id: 'other-address' },
      ])
    ).toStrictEqual(new Set(['second']));
  });
});
