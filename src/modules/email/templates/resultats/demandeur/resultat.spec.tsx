import { describe, expect, it } from 'vitest';

import { renderEmailScenario } from '@/modules/email/email.config';

import { immediateScenarios, reminderScenarios } from './resultat.scenarios';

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

it.each([
  ['proche', 'network_close', 'demander-etude', '/', '#demande-etude', 'à proximité d’un réseau'],
  ['intermediaire', 'network_intermediate', 'demander-etude', '/', '#demande-etude', 'Seul le gestionnaire'],
  ['eloigne', 'network_far', 'decouvrir-solutions', '/chaleur-renouvelable', '', 'Il existe d’autres solutions'],
  ['ccrt', 'renewable_ccrt', 'demander-accompagnement', '/chaleur-renouvelable/resultat', '#help-ademe', 'Demander un accompagnement'],
  ['franceRenov', 'renewable_france_renov', 'france-renov', '/chaleur-renouvelable/resultat', '#help-ademe', 'Trouver mon conseiller'],
])('routes the %s reminder to the right action', async (scenario, variant, action, pathname, hash, copy) => {
  const email = await renderEmailScenario('resultats.demandeur.rappel-resultat', scenario);
  const document = new DOMParser().parseFromString(email.html, 'text/html');
  const link = Array.from(document.links).find((link) => link.href.includes(`utm_content=${action}`));
  expect(document.body.textContent).toContain(copy);
  const url = new URL(link?.href ?? '');
  expect(url.searchParams.get('utm_campaign')).toStrictEqual(`resultats.demandeur.rappel-resultat.${variant}`);
  expect([url.pathname, url.hash]).toStrictEqual([pathname, hash]);
  expect(url.searchParams.get(pathname === '/' ? 'address' : 'adresse')).toContain('Rivoli');
  if (hash === '#help-ademe') {
    expect(url.searchParams.get('contact')).toStrictEqual('conseiller');
  }
});

it.each([
  ['projet', 'Réseau en projet à proximité'],
  ['sansTrace', 'distance à confirmer'],
])('never infers an absent network from an unknown distance (%s)', async (scenario, copy) => {
  const email = await renderEmailScenario('resultats.demandeur.envoi-resultat', scenario);
  expect(email.html).toContain(copy);
  expect(email.html).toContain('#demande-etude');
  expect(email.html).not.toContain('decouvrir-solutions');
});

it('only mentions and replays the heating mode when the building type is unknown', async () => {
  const email = await renderEmailScenario('resultats.demandeur.envoi-resultat', 'chauffageIndividuel');
  expect(new DOMParser().parseFromString(email.html, 'text/html').body.textContent).toContain('(chauffage individuel)');
  expect(email.html).toContain('heating=individuel');
  expect(email.html).not.toContain('typeLogement=');
});
