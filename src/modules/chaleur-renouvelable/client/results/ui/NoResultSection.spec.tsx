import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ESPACE_EXTERIEUR_VALUES } from '@/modules/chaleur-renouvelable/constants';

import { NoResultSection } from './NoResultSection';

vi.mock('@/modules/chaleur-renouvelable/client/FranceRenovAdvisorCallout', () => ({ FranceRenovAdvisorCallout: () => null }));
vi.mock('@/modules/analytics/client', () => ({ trackPostHogEvent: vi.fn() }));

describe('NoResultSection outdoor-space correction', () => {
  it.each([
    { label: 'Oui, une cour, un jardin ou un toit terrasse', value: 'jardinCours' },
    { label: 'Oui, une terrasse ou un balcon', value: 'terrasseBalcon' },
  ] as const)('recalculates with $value from the $label button', ({ label, value }) => {
    const onOutdoorSpaceChange = vi.fn();
    render(<NoResultSection simulationId="simulation" espaceExterieur="none" onOutdoorSpaceChange={onOutdoorSpaceChange} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(onOutdoorSpaceChange).toHaveBeenCalledExactlyOnceWith(value);
  });

  it.each([null, ...ESPACE_EXTERIEUR_VALUES.filter((value) => value !== 'none')])('hides the correction for %s', (espaceExterieur) => {
    render(<NoResultSection simulationId="simulation" espaceExterieur={espaceExterieur} onOutdoorSpaceChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Oui, une/ })).toBeNull();
  });
});
