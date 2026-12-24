import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { trackPostHogEvent } from '@/modules/analytics/client';

import type { SavedResultInput } from '../constants';
import { SaveResultForm } from './SaveResultForm';

const mutation = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock('@/modules/trpc/client', () => ({ default: { savedResults: { save: { useMutation: () => mutation } } } }));
vi.mock('@/modules/analytics/client', () => ({ trackPostHogEvent: vi.fn() }));

const result: SavedResultInput = {
  address: '10 rue de Rivoli, 75001 Paris',
  buildingType: 'immeuble_chauffage_collectif',
  cityCode: '75101',
  kind: 'heat-network',
  latitude: 48.8566,
  longitude: 2.3522,
};

beforeEach(() => {
  mutation.mutateAsync.mockReset().mockResolvedValue(undefined);
  vi.mocked(trackPostHogEvent).mockClear();
});

describe('saving a result without submitting a demand', () => {
  it('requires the checked terms and an email, then shows the confirmation only after a successful send', async () => {
    render(<SaveResultForm result={result} />);
    const terms = screen.getByRole('checkbox', { name: /J’accepte les/ });
    const submit = screen.getByRole('button', { name: 'Recevoir mon résultat' });
    expect(terms).toBeChecked();
    fireEvent.click(terms);
    expect(submit).toBeDisabled();
    fireEvent.click(terms);
    fireEvent.click(submit);
    await waitFor(() => expect(mutation.mutateAsync).not.toHaveBeenCalled());
    fireEvent.change(screen.getByRole('textbox', { name: /Email pour recevoir/ }), { target: { value: 'visitor@example.fr' } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('C’est envoyé'));
    expect(mutation.mutateAsync).toHaveBeenCalledWith({ acceptedTerms: true, email: 'visitor@example.fr', result });
    expect(trackPostHogEvent).not.toHaveBeenCalledWith('result:shared', expect.anything());
    expect(trackPostHogEvent).toHaveBeenCalledWith('result:email_requested', { result_type: 'heat-network' });
  });

  it('keeps the form after an SMTP failure and does not track a successful share', async () => {
    mutation.mutateAsync.mockRejectedValueOnce(new Error('SMTP failure'));
    render(<SaveResultForm result={result} />);
    fireEvent.change(screen.getByRole('textbox', { name: /Email pour recevoir/ }), { target: { value: 'visitor@example.fr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Recevoir mon résultat' }));
    await waitFor(() => expect(mutation.mutateAsync).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('status')).toBeNull();
    expect(trackPostHogEvent).not.toHaveBeenCalledWith('result:shared', expect.anything());
  });
});
