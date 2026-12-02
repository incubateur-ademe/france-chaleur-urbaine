import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { describe, expect, it, vi } from 'vitest';

import { ESPACE_EXTERIEUR_VALUES } from '../constants';
import ChoixChauffageForm from './ChoixChauffageForm';

const mocks = vi.hoisted(() => ({ push: vi.fn(), start: vi.fn(), track: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/modules/analytics/client', () => ({ trackPostHogEvent: mocks.track }));
vi.mock('@/modules/simulation-tracking/client/useSimulationTracking', () => ({ useStartSimulation: () => mocks.start }));
vi.mock('./hooks/useAddressEligibility', () => ({
  useAddressEligibility: () => ({ geoAddress: { properties: { label: 'Paris' } }, onSelectGeoAddress: vi.fn(), setGeoAddress: vi.fn() }),
}));

const searchParams = '?adresse=Paris&typeLogement=maison_individuelle&typeRadiateur=radiateur-eau';

describe('ChoixChauffageForm required outdoor spaces', () => {
  it('blocks submission without an outdoor-space answer', async () => {
    const { container } = render(
      <NuqsTestingAdapter searchParams={searchParams}>
        <ChoixChauffageForm />
      </NuqsTestingAdapter>
    );
    expect(screen.getByRole('button', { name: 'Comparer les solutions' })).toBeDisabled();
    const form = container.querySelector('form');
    if (!form) {
      throw new Error('Missing comparison form');
    }
    await act(async () => fireEvent.submit(form));
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it.each(ESPACE_EXTERIEUR_VALUES)('starts with the explicit answer %s', async (value) => {
    render(
      <NuqsTestingAdapter searchParams={`${searchParams}&espaceExterieur=${value}`}>
        <ChoixChauffageForm />
      </NuqsTestingAdapter>
    );
    const submit = screen.getByRole('button', { name: 'Comparer les solutions' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(mocks.start).toHaveBeenCalledExactlyOnceWith());
    expect(mocks.track.mock.calls.filter(([event]) => event === 'fcr_landing:simulation_started')).toStrictEqual([
      [
        'fcr_landing:simulation_started',
        {
          address_filled: true,
          emitter_type: 'radiateur-eau',
          heating_mode: 'maison_individuelle',
          outdoor_space: value,
          outdoor_space_required: true,
        },
      ],
    ]);
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/chaleur-renouvelable/resultat'));
  });
});
