import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHomeFormInitialValues } from './useHomeFormInitialValues';

const state = vi.hoisted(() => ({ parameters: new URLSearchParams() }));
vi.mock('@/hooks/useInitialSearchParam', () => ({ default: (key: string) => state.parameters.get(key) }));
vi.mock('@/modules/app/client/hooks/useUserInfo', () => ({
  default: () => ({ userInfo: { address: 'Previous address', heatingType: 'collectif' } }),
}));

beforeEach(() => {
  state.parameters = new URLSearchParams();
});

describe('reopening a saved heat-network result', () => {
  it.each([
    { auto: true, query: 'address=Paris&typeLogement=maison_individuelle', type: 'maison_individuelle' },
    { auto: true, query: 'address=Paris&heating=individuel', type: 'immeuble_chauffage_individuel' },
    { auto: false, query: 'address=Paris&typeLogement=invalid', type: 'immeuble_chauffage_collectif' },
  ])('restores the building type and automatic test for $query', ({ query, type, auto }) => {
    state.parameters = new URLSearchParams(query);
    const { result } = renderHook(() => useHomeFormInitialValues());
    expect({
      address: result.current.addressLabel,
      auto: result.current.shouldAutoSubmit,
      type: result.current.defaultValues.typeLogement,
    }).toStrictEqual({ address: 'Paris', auto, type });
  });
});
