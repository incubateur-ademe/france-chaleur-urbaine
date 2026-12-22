import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ContactForm } from './ContactForm';

vi.mock('@/modules/app/client/hooks/useUserInfo', () => ({
  default: () => ({
    setUserInfo: vi.fn(),
    userInfo: {
      company: 'Entreprise',
      companyType: 'Gestionnaire de parc tertiaire',
      email: 'test@example.com',
      firstName: 'Jean',
      heatingEnergy: 'gaz',
      lastName: 'Dupont',
      structure: 'Tertiaire',
    },
  }),
}));

const certificateLabel = /Je souhaiterais obtenir une attestation/;

describe('ContactForm certificate request', () => {
  it.each([true, undefined])('hides the checkbox when eligibility is %s', (isEligible) => {
    render(<ContactForm onSubmit={vi.fn()} isEligible={isEligible} />);

    expect(screen.queryByRole('checkbox', { name: certificateLabel })).not.toBeInTheDocument();
  });

  it('submits the certificate request for a professional on a non-eligible address', async () => {
    const onSubmit = vi.fn();
    render(<ContactForm onSubmit={onSubmit} isEligible={false} />);

    fireEvent.click(screen.getByRole('checkbox', { name: certificateLabel }));
    fireEvent.click(screen.getByRole('checkbox', { name: /J’accepte/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].hasNonConnectionCertificateRequest).toStrictEqual(true);
  });

  it.each(['profile', 'eligibility'])('discards a checked request after a %s change', async (change) => {
    const onSubmit = vi.fn();
    const { rerender } = render(<ContactForm onSubmit={onSubmit} isEligible={false} />);

    fireEvent.click(screen.getByRole('checkbox', { name: certificateLabel }));
    if (change === 'profile') {
      fireEvent.change(screen.getByRole('combobox', { name: /Vous êtes/ }), { target: { value: 'Copropriété' } });
    } else {
      rerender(<ContactForm onSubmit={onSubmit} isEligible />);
    }
    expect(screen.queryByRole('checkbox', { name: certificateLabel })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /J’accepte/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].hasNonConnectionCertificateRequest).toStrictEqual(false);
  });
});
