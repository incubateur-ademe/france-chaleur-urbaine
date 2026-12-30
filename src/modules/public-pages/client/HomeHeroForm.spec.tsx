import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BANAddressFeature } from '@/modules/ban/types';

import { HomeHeroForm } from './HomeHeroForm';

const errorMessage = 'Une adresse précise est nécessaire pour identifier votre bâtiment et proposer des solutions pertinentes';
const street: BANAddressFeature = {
  geometry: { coordinates: [2, 44], type: 'Point' },
  properties: {
    city: 'Figeac',
    citycode: '46102',
    context: '46, Lot, Occitanie',
    housenumber: '',
    id: '46102_street',
    importance: 0.5,
    label: 'chemin des Crêtes 46100 Figeac',
    name: 'chemin des Crêtes',
    postcode: '46100',
    score: 1,
    street: 'chemin des Crêtes',
    type: 'street',
    x: 0,
    y: 0,
  },
  type: 'Feature',
};
const address: BANAddressFeature = {
  ...street,
  properties: { ...street.properties, housenumber: '14', label: '14 chemin des Crêtes 46100 Figeac', type: 'housenumber' },
};

const experiment = vi.hoisted(() => ({ defaultMode: 'raccordement' as 'raccordement' | 'comparateur' }));
beforeEach(() => {
  experiment.defaultMode = 'raccordement';
});

vi.mock('./useHomeDefaultMode', () => ({ useHomeDefaultMode: () => ({ defaultMode: experiment.defaultMode, markInteracted: vi.fn() }) }));

vi.mock('next/router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@react-hookz/web', () => ({ useResizeObserver: () => {} }));
vi.mock('@/modules/app/client/hooks/useUserInfo', () => ({ default: () => ({ setUserInfo: vi.fn(), userInfo: {} }) }));
const testEligibility = vi.hoisted(() => vi.fn());
vi.mock('./hooks/useEligibilityTest', async () => {
  const { useState } = await import('react');
  return {
    useEligibilityTest: () => {
      const [contactReady, setContactReady] = useState(false);
      return {
        contactReady,
        isLoading: false,
        testEligibility: (feature: BANAddressFeature, heating: string) => {
          testEligibility(feature, heating);
          setContactReady(true);
        },
      };
    },
  };
});
vi.mock('./EligibilityContactModal', () => ({
  EligibilityContactModal: ({ contactReady, buildingType }: { contactReady: boolean; buildingType: string }) =>
    contactReady ? <div role="dialog">{buildingType}</div> : null,
}));
vi.mock('@/modules/analytics/client', () => ({ AnalyticsFormId: { form_test_adresse: 'test-address' }, trackPostHogEvent: vi.fn() }));
vi.mock('@/modules/ban/client', () => ({
  BAN_MIN_QUERY_LENGTH: 3,
  searchBANAddresses: async ({ query }: { query: string }) => (query.startsWith('14') ? [address] : [street]),
}));

const selectAddress = async (label: string) => {
  const input = screen.getByRole('combobox', { name: 'Mon bâtiment est au' });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: label } });
  fireEvent.click(await screen.findByRole('option', { name: label }));
  return input;
};

afterEach(() => {
  window.history.replaceState(null, '', '/');
  testEligibility.mockClear();
});

it('restores a saved house, reruns the network test and opens the result in comparator variant B', async () => {
  experiment.defaultMode = 'comparateur';
  const query = new URLSearchParams({ address: address.properties.label, mode: 'raccordement', typeLogement: 'maison_individuelle' });
  window.history.replaceState(null, '', `/?${query}`);
  render(
    <NuqsTestingAdapter hasMemory searchParams={query}>
      <HomeHeroForm />
    </NuqsTestingAdapter>
  );
  expect(await screen.findByRole('dialog')).toHaveTextContent('maison_individuelle');
  expect(testEligibility.mock.calls).toStrictEqual([[address, 'individuel']]);
});

describe('home comparator address validation', () => {
  it('requires an explicit outdoor-space answer before starting a comparison', async () => {
    render(
      <NuqsTestingAdapter hasMemory searchParams="?mode=comparateur">
        <HomeHeroForm />
      </NuqsTestingAdapter>
    );
    await selectAddress(address.properties.label);
    fireEvent.change(screen.getByRole('combobox', { name: /C’est un/ }), { target: { value: 'maison_individuelle' } });
    fireEvent.change(screen.getByRole('combobox', { name: /Type de radiateurs/ }), { target: { value: 'radiateur-eau' } });
    const outdoorSpace = screen.getByRole('combobox', { name: /Espaces extérieurs disponibles/ });
    const submit = screen.getByRole('button', { name: 'Comparer les solutions' });
    expect(outdoorSpace).toHaveValue('');
    expect(submit).toBeDisabled();
    fireEvent.change(outdoorSpace, { target: { value: 'none' } });
    await waitFor(() => expect(submit).toBeEnabled());
  });

  it('preselects the comparator in variant B, then hides its fields when selecting the network test', async () => {
    experiment.defaultMode = 'comparateur';
    render(
      <NuqsTestingAdapter hasMemory>
        <HomeHeroForm />
      </NuqsTestingAdapter>
    );
    expect(screen.getByRole('radio', { name: /Comparer toutes les solutions/ })).toBeChecked();
    expect(screen.getByRole('combobox', { name: /Type de radiateurs/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Savoir seulement si/ }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /Savoir seulement si/ })).toBeChecked());
    expect(screen.queryByRole('combobox', { name: /Type de radiateurs/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /Espaces extérieurs disponibles/ })).toBeNull();
  });

  it('preserves an explicit network-test link in variant B', () => {
    experiment.defaultMode = 'comparateur';
    render(
      <NuqsTestingAdapter hasMemory searchParams="?mode=raccordement">
        <HomeHeroForm />
      </NuqsTestingAdapter>
    );
    expect(screen.getByRole('radio', { name: /Savoir seulement si/ })).toBeChecked();
    expect(screen.queryByRole('combobox', { name: /Type de radiateurs/ })).toBeNull();
  });

  it('shows the address error when switching to the comparator after selecting a street, and clears it in eligibility mode', async () => {
    render(
      <NuqsTestingAdapter hasMemory>
        <HomeHeroForm />
      </NuqsTestingAdapter>
    );
    const input = await selectAddress(street.properties.label);
    expect(screen.queryByText(errorMessage)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /Comparer toutes les solutions/ }));
    expect(await screen.findByText(errorMessage)).toBeInTheDocument();
    expect(input).toHaveClass('fr-input--error');

    fireEvent.click(screen.getByRole('radio', { name: /Savoir seulement si je peux me raccorder/ }));
    await waitFor(() => expect(screen.queryByText(errorMessage)).toBeNull());
    expect(input).not.toHaveClass('fr-input--error');
  });

  it('shows the error on street selection in comparator mode and clears it when a precise address is selected', async () => {
    render(
      <NuqsTestingAdapter hasMemory searchParams="?mode=comparateur">
        <HomeHeroForm />
      </NuqsTestingAdapter>
    );
    const input = await selectAddress(street.properties.label);
    expect(await screen.findByText(errorMessage)).toBeInTheDocument();
    expect(input).toHaveClass('fr-input--error');

    await selectAddress(address.properties.label);
    await waitFor(() => expect(screen.queryByText(errorMessage)).toBeNull());
    expect(input).not.toHaveClass('fr-input--error');
  });
});

it('replays a heating-only test without preselecting a building type', async () => {
  const query = new URLSearchParams({ address: address.properties.label, heating: 'individuel', mode: 'raccordement' });
  window.history.replaceState(null, '', `/?${query}`);
  render(
    <NuqsTestingAdapter hasMemory searchParams={query}>
      <HomeHeroForm />
    </NuqsTestingAdapter>
  );
  expect(await screen.findByRole('dialog')).toBeEmptyDOMElement();
  expect(screen.getByRole('combobox', { name: /C’est un/ })).toHaveValue('');
  expect(testEligibility.mock.calls).toStrictEqual([[address, 'individuel']]);
});
