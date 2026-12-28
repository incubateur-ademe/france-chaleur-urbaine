import { expect, test } from '@playwright/test';

test('save a network result, reopen it from Mailpit and cancel the reminder', async ({ page, request }) => {
  test.setTimeout(180_000);
  const address = '10 Rue de Rivoli 75004 Paris';
  const email = `saved-result-${crypto.randomUUID()}@example.test`;
  const parameters = new URLSearchParams({ address, mode: 'raccordement', typeLogement: 'immeuble_chauffage_collectif' });
  await page.route('**/geocodage/search?*', (route) =>
    route.fulfill({
      json: {
        features: [
          {
            geometry: { coordinates: [2.361, 48.855], type: 'Point' },
            properties: {
              city: 'Paris',
              citycode: '75104',
              id: '75104_0001_00010',
              label: address,
              postcode: '75004',
              type: 'housenumber',
            },
            type: 'Feature',
          },
        ],
        type: 'FeatureCollection',
      },
    })
  );
  await page.goto(`/?${parameters}`);
  const heading = page.getByRole('heading', { name: 'Sauvegarder ce résultat' });
  await expect(heading).toBeVisible({ timeout: 45_000 });
  await page.getByRole('textbox', { name: /Email pour recevoir ce résultat/ }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon résultat' }).click();
  await expect(page.getByText(/C’est envoyé/)).toBeVisible({ timeout: 30_000 });

  const mailpit = 'http://localhost:8025/api/v1';
  const findEmail = async () => {
    const response = await request.get(`${mailpit}/search`, { params: { query: `to:${email}` } });
    return (await response.json()).messages[0]?.ID;
  };
  await expect.poll(findEmail).toBeTruthy();
  const response = await request.get(`${mailpit}/message/${await findEmail()}`);
  const { HTML } = await response.json();
  const readLink = async (label: string) => {
    const href = await page.evaluate(
      ({ html, label }) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return Array.from(doc.links).find((link) => link.textContent?.trim() === label)?.href;
      },
      { html: HTML, label }
    );
    if (!href) {
      throw new Error(`Missing link: ${label}`);
    }
    const url = new URL(href);
    return url.pathname + url.search + url.hash;
  };
  const replay = await readLink('Revoir mon résultat');
  const cancel = await readLink('Annuler ce rappel');
  await page.goto(replay);
  await expect(heading).toBeVisible({ timeout: 60_000 });
  await page.goto(cancel);
  await expect(page.getByText(/Votre rappel a été annulé/)).toBeVisible({ timeout: 60_000 });
});
