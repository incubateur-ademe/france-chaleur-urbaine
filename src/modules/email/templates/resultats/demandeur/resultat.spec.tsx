import { describe, expect, it } from 'vitest';

import { renderEmailScenario } from '@/modules/email/email.config';

import { immediateScenarios, reminderScenarios } from './resultat';

describe.each([
  { scenarios: immediateScenarios, type: 'resultats.demandeur.envoi-resultat' as const },
  { scenarios: reminderScenarios, type: 'resultats.demandeur.rappel-resultat' as const },
])('$type', ({ type, scenarios }) => {
  it.each(Object.keys(scenarios))('renders %s with a cancellation link and campaign-tagged CTA', async (scenario) => {
    const email = await renderEmailScenario(type, scenario);
    expect(email.text).toContain('Annuler ce rappel');
    expect(email.html).toContain('/annuler-rappel-resultat?token=');
    expect(email.html).toContain(`utm_campaign=${type}`);
    expect(email.html).not.toContain('undefined');
  });
});
