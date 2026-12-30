import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { trackPostHogEvent } from '@/modules/analytics/client';

import { ShareResultButton } from './ShareResultButton';

vi.mock('@/modules/analytics/client', () => ({ trackPostHogEvent: vi.fn() }));
vi.mock('./SaveResultForm', () => ({ SaveResultForm: () => <div>Formulaire email</div> }));

it('disables sharing until the simulation is ready', () => {
  render(<ShareResultButton result={null} />);
  expect(screen.getByRole('button', { name: 'Partager' })).toBeDisabled();
});

it('tracks opening the dialog and copying the simulation link', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  render(
    <ShareResultButton
      result={{
        address: 'Paris',
        buildingType: 'maison_individuelle',
        cityCode: '75056',
        kind: 'renewable',
        latitude: 48.86,
        longitude: 2.35,
        parameters: { dpe: 'B' },
        solutionIds: [],
      }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Partager' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Copier le lien de ma simulation' }));
  await waitFor(() =>
    expect(copy).toHaveBeenCalledWith(
      `${window.location.origin}/chaleur-renouvelable/resultat?dpe=B&adresse=Paris&typeLogement=maison_individuelle`
    )
  );
  expect(trackPostHogEvent).toHaveBeenCalledWith('fcr_results:share_button_clicked');
  expect(trackPostHogEvent).toHaveBeenCalledWith('result:shared', { method: 'copy', result_type: 'renewable' });
  copy.mockRestore();
});

it('keeps copying available without a resolved address and hides the email form', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  render(<ShareResultButton result={{ kind: 'copy-only', parameters: { adresse: 'Rue inconnue', dpe: 'C' } }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Partager' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Copier le lien de ma simulation' }));
  expect(copy).toHaveBeenCalledWith(`${window.location.origin}/chaleur-renouvelable/resultat?adresse=Rue+inconnue&dpe=C`);
  expect(screen.queryByText('Formulaire email')).toBeNull();
  await screen.findByText('Lien copié');
  copy.mockRestore();
});
